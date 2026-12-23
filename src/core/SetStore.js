import { HeaderSet } from '../core/HeaderSet.js';
import { StorageService } from './storage.js';
import {
  buildRequestCondition,
  createAllRequestsMatch,
  hasConditionConstraints,
  isAllRequestsMatch,
  RequestFilterLimits,
  normalizeRequestMatch,
  RESOURCE_TYPES
} from '../core/conditions.js';
import { ValidationUtils } from './validation.js';
import { t } from './i18n.js';
import { normalizeHeaderOperation, headerOperationError } from './operations.js';
import { cookieToHeaderAction } from './cookies.js';
import { cspToHeaderAction } from './csp.js';
import { buildRedirectDnr, normalizeRedirect } from './redirects.js';
import { resolveDynamicValue } from './dynamicValues.js';

const DEFAULT_UI_STATE = {
  selectedSetId: '',
  showNotes: false,
  notesPreferenceSet: false,
  theme: 'system'
};

const THEMES = ['system', 'light', 'dark'];

// Ключи хранилища. Старые имена читаются один раз при миграции.
const STORAGE_KEYS = {
  sets: 'sets',
  uiState: 'uiState',
  importSnapshot: 'importSnapshot',
  legacySets: 'configs',
  legacyUiState: 'popupState'
};

function stableRuleId(parts, usedIds) {
  const value = parts.join('\u0000');
  let hash = 2166136261;
  for (let index = 0; index < value.length; index += 1) {
    hash ^= value.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }

  let id = (hash >>> 0) & 0x7fffffff;
  if (id === 0) id = 1;
  while (usedIds.has(id)) {
    id = id === 0x7fffffff ? 1 : id + 1;
  }
  usedIds.add(id);
  return id;
}

function sameRule(left, right) {
  return JSON.stringify(left) === JSON.stringify(right);
}

function conditionId(condition) {
  return String(condition?.id || '');
}

/**
 * Owns Profile persistence and compiles the implicit Rule in each Profile to
 * declarativeNetRequest rules.
 */
export class SetStore {
  constructor() {
    this.storage = new StorageService();
    this.sets = [];
    this.uiState = { ...DEFAULT_UI_STATE };
    this.importSnapshot = null;
    this._ruleUpdatePromise = Promise.resolve();
  }

  async init() {
    await Promise.all([
      this.loadSets(),
      this.loadUiState(),
      this.loadImportSnapshot()
    ]);
    await this.ensureUiState();
  }

  async loadImportSnapshot() {
    try {
      const snapshot = await this.storage.get(STORAGE_KEYS.importSnapshot);
      this.importSnapshot = snapshot
        && typeof snapshot === 'object'
        && Array.isArray(snapshot.sets)
        ? snapshot
        : null;
    } catch (error) {
      console.error('Failed to load import snapshot:', error);
      this.importSnapshot = null;
    }
  }

  async captureImportSnapshot() {
    const snapshot = {
      sets: this.sets.map(set => set.toJSON()),
      uiState: { ...this.uiState }
    };
    this.importSnapshot = snapshot;
    try {
      await this.storage.set(STORAGE_KEYS.importSnapshot, snapshot);
    } catch (error) {
      // Снимок в памяти всё равно позволит отменить импорт до перезапуска.
      console.warn('Failed to persist import snapshot:', error?.message || error);
    }
    return snapshot;
  }

  async loadSets() {
    try {
      const current = await this.storage.get(STORAGE_KEYS.sets);
      let raw = current;
      let migrated = false;
      if (!Array.isArray(raw)) {
        const legacy = await this.storage.get(STORAGE_KEYS.legacySets);
        if (Array.isArray(legacy)) {
          raw = legacy;
          migrated = true;
        }
      }
      this.sets = (Array.isArray(raw) ? raw : []).map(setData =>
        HeaderSet.fromJSON(setData)
      );
      if (migrated) {
        await this.saveSets();
        await this.storage.remove(STORAGE_KEYS.legacySets);
        console.info('HeaderKit: перенёс наборы из старого хранилища');
      }
    } catch (error) {
      console.error('Failed to load sets:', error);
      this.sets = [];
    }
  }

  async loadUiState() {
    try {
      let state = await this.storage.get(STORAGE_KEYS.uiState);
      let migrated = false;
      if (!state || typeof state !== 'object') {
        const legacy = await this.storage.get(STORAGE_KEYS.legacyUiState);
        if (legacy && typeof legacy === 'object') {
          state = legacy;
          migrated = true;
        }
      }
      const selectedSetId = state?.selectedSetId ?? state?.selectedProfileId ?? '';
      const showNotes = typeof state?.showNotes === 'boolean'
        ? state.showNotes
        : state?.showComments === true;
      const notesPreferenceSet = typeof state?.notesPreferenceSet === 'boolean'
        ? state.notesPreferenceSet
        : typeof state?.commentsPreferenceSet === 'boolean'
          ? state.commentsPreferenceSet
          : typeof state?.showNotes === 'boolean';
      const theme = THEMES.includes(state?.theme) ? state.theme : 'system';
      this.uiState = {
        ...DEFAULT_UI_STATE,
        selectedSetId: String(selectedSetId || ''),
        showNotes,
        notesPreferenceSet,
        theme
      };
      if (migrated) {
        await this.saveUiState();
        await this.storage.remove(STORAGE_KEYS.legacyUiState);
      }
    } catch (error) {
      console.error('Failed to load popup state:', error);
      this.uiState = { ...DEFAULT_UI_STATE };
    }
  }

  async ensureUiState() {
    if (!this.sets.length) {
      this.uiState.selectedSetId = '';
      return;
    }
    if (!this.getSetById(this.uiState.selectedSetId)) {
      this.uiState.selectedSetId = this.sets[0].id;
      await this.saveUiState();
    }
  }

  async saveSets() {
    const data = this.sets.map(set => set.toJSON());
    await this.storage.set(STORAGE_KEYS.sets, data);
  }

  async saveUiState() {
    await this.storage.set(STORAGE_KEYS.uiState, { ...this.uiState });
  }

  getSets() {
    return this.sets;
  }

  getState() {
    return {
      sets: this.sets,
      selectedSetId: this.uiState.selectedSetId,
      showNotes: this.uiState.showNotes === true,
      notesPreferenceSet: this.uiState.notesPreferenceSet === true,
      theme: this.uiState.theme || 'system',
      canUndoImport: !!this.importSnapshot
    };
  }

  getSetById(id) {
    return this.sets.find(config => config.id === id);
  }

  assertSetConditionLimit(config) {
    const count = (config.rules || []).reduce((total, rule) =>
      total + (rule.conditions || []).filter(match =>
        !isAllRequestsMatch(match)
      ).length, 0);
    if (count > RequestFilterLimits.MAX_FILTERS_PER_PROFILE) {
      throw new Error(t('setConditionLimit', RequestFilterLimits.MAX_FILTERS_PER_PROFILE));
    }
  }

  async addSet(configData) {
    const config = new HeaderSet(configData);
    this.assertSetConditionLimit(config);
    this.sets.push(config);
    if (!this.uiState.selectedSetId) {
      this.uiState.selectedSetId = config.id;
    }
    await Promise.all([this.saveSets(), this.saveUiState()]);
    return config;
  }

  replaceableEmptySet() {
    if (this.sets.length !== 1) return null;

    const profile = this.sets[0];
    const hasHeaderContent = (profile.rules || []).some(rule =>
      (rule.headers || []).some(action =>
        String(action?.name || '').trim()
        || String(action?.value || '')
        || String(action?.note || '')
      )
    );
    const hasFilterContent = (profile.rules || []).some(rule =>
      (rule.conditions || []).some(match =>
        !isAllRequestsMatch(match)
        && (String(match?.expression || '').trim()
          || hasConditionConstraints(match))
      )
    );
    const hasPageMatchContent = (profile.pageMatches || []).some(match =>
      String(match?.expression || '').trim()
    );
    const hasExtraContent = (profile.redirects || []).length
      || (profile.cookies || []).length
      || (profile.csp || []).length;

    return hasHeaderContent || hasFilterContent || hasPageMatchContent
      || hasExtraContent
      ? null
      : profile;
  }

  async importSet(configData) {
    await this.captureImportSnapshot();
    const replaceable = this.replaceableEmptySet();
    if (!replaceable) return this.addSet(configData);

    const imported = await this.updateSet(replaceable.id, configData);
    this.uiState.selectedSetId = imported.id;
    await this.saveUiState();
    return imported;
  }

  uniqueImportedName(sourceName) {
    const existing = new Set(this.sets.map(set => set.name.trim().toLowerCase()));
    const base = `${sourceName} (импорт)`;
    if (!existing.has(base.toLowerCase())) return base;
    let index = 2;
    while (existing.has(`${base} ${index}`.toLowerCase())) index += 1;
    return `${base} ${index}`;
  }

  /**
   * Импортирует несколько наборов. Совпадения имён разрешаются по карте
   * resolutions: replace — заменить существующий набор, rename — добавить
   * с уникальным именем, copy — добавить копию с тем же именем.
   */
  async importSets(configs = [], resolutions = {}) {
    const list = Array.isArray(configs) ? configs : [];
    if (!list.length) throw new Error(t('importNoSets'));
    if (list.length > RequestFilterLimits.MAX_SETS_PER_FILE) {
      throw new Error(t('importTooManySets', RequestFilterLimits.MAX_SETS_PER_FILE));
    }

    const previousSets = this.sets.slice();
    const previousUiState = { ...this.uiState };
    await this.captureImportSnapshot();
    this.sets = this.sets.slice();
    const importedIds = [];
    try {
      for (const configData of list) {
        const incomingName = String(configData?.name ?? '').trim()
          || 'Без названия';
        const nameKey = incomingName.toLowerCase();
        const existing = this.sets.find(set =>
          set.name.trim().toLowerCase() === nameKey
        );
        const resolution = existing
          ? (resolutions?.[nameKey] || 'rename')
          : '';
        if (existing && resolution === 'replace') {
          const updated = await this.updateSet(existing.id, {
            ...configData,
            name: incomingName
          });
          importedIds.push(updated.id);
          continue;
        }
        const name = existing && resolution === 'rename'
          ? this.uniqueImportedName(incomingName)
          : incomingName;
        const profile = new HeaderSet({
          ...configData,
          id: undefined,
          name
        });
        this.assertSetConditionLimit(profile);
        this.sets.push(profile);
        importedIds.push(profile.id);
      }
      if (importedIds.length) this.uiState.selectedSetId = importedIds[0];
      await Promise.all([this.saveSets(), this.saveUiState()]);
    } catch (error) {
      this.sets = previousSets;
      this.uiState = previousUiState;
      try {
        await Promise.all([this.saveSets(), this.saveUiState()]);
      } catch (_) {
        // Исходное состояние всё равно восстановлено в памяти.
      }
      throw error;
    }
    return this.getState();
  }

  async undoImport() {
    if (!this.importSnapshot) throw new Error(t('nothingToUndo'));
    const snapshot = this.importSnapshot;
    const previousSets = this.sets;
    const previousUiState = { ...this.uiState };
    this.sets = (snapshot.sets || []).map(data => HeaderSet.fromJSON(data));
    this.uiState = {
      ...DEFAULT_UI_STATE,
      ...(snapshot.uiState || {})
    };
    await this.ensureUiState();
    try {
      await Promise.all([this.saveSets(), this.saveUiState()]);
    } catch (error) {
      this.sets = previousSets;
      this.uiState = previousUiState;
      throw error;
    }
    this.importSnapshot = null;
    try {
      await this.storage.remove(STORAGE_KEYS.importSnapshot);
    } catch (error) {
      console.warn('Failed to remove import snapshot:', error?.message || error);
    }
    return this.getState();
  }

  async updateSet(id, configData) {
    const configIndex = this.sets.findIndex(config => config.id === id);
    if (configIndex === -1) throw new Error('Набор не найден');

    const current = this.sets[configIndex];
    const merged = new HeaderSet({
      ...current.toJSON(),
      ...configData,
      id: current.id,
      active: typeof configData.active === 'boolean'
        ? configData.active
        : (typeof configData.enabled === 'boolean' ? configData.enabled : current.active)
    });

    // Compatibility for callers that still patch the old flat fields.
    if (Array.isArray(configData.headers)) merged.headers = configData.headers;
    if (Array.isArray(configData.conditions)) merged.conditions = configData.conditions;

    this.assertSetConditionLimit(merged);
    merged.updatedAt = Date.now();
    this.sets[configIndex] = merged;
    try {
      await this.saveSets();
    } catch (error) {
      this.sets[configIndex] = current;
      throw error;
    }
    return merged;
  }

  async toggleSet(id, active) {
    const config = this.getSetById(id);
    if (!config) throw new Error('Набор не найден');

    config.setEnabled(active);
    await this.saveSets();
    return config;
  }

  nextSetName() {
    const existing = new Set(this.sets.map(config => config.name.trim().toLowerCase()));
    let index = 1;
    while (existing.has(`набор ${index}`.toLowerCase())) index += 1;
    return `Набор ${index}`;
  }

  duplicateName(sourceName) {
    const existing = new Set(this.sets.map(config => config.name.trim().toLowerCase()));
    const base = `${sourceName} — копия`;
    if (!existing.has(base.toLowerCase())) return base;
    let index = 2;
    while (existing.has(`${base} ${index}`.toLowerCase())) index += 1;
    return `${base} ${index}`;
  }

  async createSet() {
    if (this.sets.length === 1
      && this.sets[0].name === 'Без названия') {
      this.sets[0].name = 'Набор 1';
    }

    const profile = new HeaderSet({
      name: this.nextSetName(),
      active: true,
      rules: [{
        name: '',
        enabled: true,
        conditions: [createAllRequestsMatch()],
        headers: []
      }]
    });
    this.sets.push(profile);
    this.uiState.selectedSetId = profile.id;
    await Promise.all([this.saveSets(), this.saveUiState()]);
    return profile;
  }

  async duplicateSet(id) {
    const source = this.getSetById(id);
    if (!source) throw new Error('Набор не найден');

    if (this.sets.length === 1
      && source.name === 'Без названия') {
      source.name = 'Набор 1';
    }

    const profile = HeaderSet.duplicate(source, this.duplicateName(source.name));
    this.sets.push(profile);
    this.uiState.selectedSetId = profile.id;
    await Promise.all([this.saveSets(), this.saveUiState()]);
    return profile;
  }

  async deleteSet(id) {
    const index = this.sets.findIndex(config => config.id === id);
    if (index === -1) throw new Error('Набор не найден');

    const [deleted] = this.sets.splice(index, 1);
    if (!this.sets.length) {
      const replacement = new HeaderSet({
        name: 'Без названия',
        active: false,
        rules: [{
          name: '',
          enabled: true,
          conditions: [createAllRequestsMatch()],
          headers: []
        }]
      });
      this.sets.push(replacement);
      this.uiState.selectedSetId = replacement.id;
    } else if (this.uiState.selectedSetId === id) {
      this.uiState.selectedSetId =
        this.sets[Math.min(index, this.sets.length - 1)].id;
    }

    await Promise.all([this.saveSets(), this.saveUiState()]);
    return deleted;
  }

  async selectSet(id) {
    if (!this.getSetById(id)) throw new Error('Набор не найден');
    this.uiState.selectedSetId = id;
    await this.saveUiState();
    return this.getState();
  }

  async setShowNotes(showNotes) {
    if (typeof showNotes !== 'boolean') {
      throw new Error('Show comments must be a boolean');
    }
    const previous = { ...this.uiState };
    this.uiState.showNotes = showNotes;
    this.uiState.notesPreferenceSet = true;
    try {
      await this.saveUiState();
    } catch (error) {
      this.uiState = previous;
      throw error;
    }
    return { showNotes };
  }

  async setTheme(theme) {
    if (!THEMES.includes(theme)) {
      throw new Error('Theme must be system, light or dark');
    }
    const previous = { ...this.uiState };
    this.uiState.theme = theme;
    try {
      await this.saveUiState();
    } catch (error) {
      this.uiState = previous;
      throw error;
    }
    return { theme };
  }

  async revealImportedComments(profile) {
    if (this.uiState.showNotes || this.uiState.notesPreferenceSet
      || !profile.headers.some(header => String(header.note || '').trim())) return;

    // A successful import can reveal a useful default, but only a manual
    // переключатель меняет notesPreferenceSet. Это не сохраняется в наборах.
    this.uiState.showNotes = true;
    try {
      await this.saveUiState();
    } catch (error) {
      this.uiState.showNotes = false;
      throw error;
    }
  }

  getEnabledSets() {
    return this.sets.filter(config => config.active);
  }

  enabledHeaderActions(rule) {
    const requestByName = new Map();
    const responseByName = new Map();
    (rule.headers || []).forEach(action => {
      if (action.enabled === false) return;
      const name = String(action.name || '').trim();
      const value = resolveDynamicValue(action.value ?? '');
      const direction = action.direction === 'response' ? 'response' : 'request';
      const operation = normalizeHeaderOperation(action.operation);
      if (ValidationUtils.validateHeaderName(name).length) return;
      if (operation !== 'remove' && ValidationUtils.validateHeaderValue(value).length) return;
      if (headerOperationError(direction, operation, name)) return;
      const target = direction === 'response' ? responseByName : requestByName;
      const compiled = { header: name, operation };
      if (operation !== 'remove') compiled.value = value;
      target.set(name.toLowerCase(), compiled);
    });
    return {
      requestHeaders: [...requestByName.values()],
      responseHeaders: [...responseByName.values()]
    };
  }

  /**
   * Build one DNR rule per Profile/Request Match. All Header actions in the
   * неявное правило с теми же условиями, что даёт OR для нескольких условий.
   */
  buildDnrRules(enabledConfigs) {
    const rules = [];
    const usedRuleIds = new Set();

    enabledConfigs.forEach((profile, profileIndex) => {
      let profileFilterCount = 0;
      (profile.rules || []).forEach(rule => {
        if (rule?.enabled === false) return;
        const headerActions = this.enabledHeaderActions(rule);
        if (!headerActions.requestHeaders.length
          && !headerActions.responseHeaders.length) return;

        (rule.conditions || []).forEach(match => {
          if (match?.enabled === false) return;
          if (!isAllRequestsMatch(match)) {
            profileFilterCount += 1;
            if (profileFilterCount > RequestFilterLimits.MAX_FILTERS_PER_PROFILE) {
              return;
            }
          }
          const condition = buildRequestCondition(match, RESOURCE_TYPES);
          if (!condition) return;

          rules.push({
            id: stableRuleId([
              String(profile.id || ''),
              String(rule.id || ''),
              String(match.id || '')
            ], usedRuleIds),
            // Later Profiles are newer and deterministically win if two active
            // Profiles set the same Header on the same request.
            priority: profileIndex + 1,
            action: {
              type: 'modifyHeaders',
              ...(headerActions.requestHeaders.length
                ? { requestHeaders: headerActions.requestHeaders }
                : {}),
              ...(headerActions.responseHeaders.length
                ? { responseHeaders: headerActions.responseHeaders }
                : {})
            },
            condition
          });
        });
      });

      const basePriority = (profileIndex + 1) * 1000;
      (profile.redirects || []).forEach((redirect, index) => {
        if (redirect?.enabled === false) return;
        const normalizedRedirect = normalizeRedirect(redirect);
        const compiled = buildRedirectDnr(normalizedRedirect.condition, normalizedRedirect.target);
        if (compiled.error) return;
        rules.push({
          id: stableRuleId([
            String(profile.id || ''),
            'redirect',
            String(redirect.id || ''),
            String(conditionId(redirect.condition))
          ], usedRuleIds),
          priority: basePriority + index + 1,
          action: compiled.action,
          condition: compiled.condition
        });
      });

      (profile.cookies || []).forEach((cookie, index) => {
        if (cookie?.enabled === false) return;
        const compiled = cookieToHeaderAction(cookie);
        if (!compiled) return;
        const condition = buildRequestCondition(compiled.condition, RESOURCE_TYPES);
        if (!condition) return;
        const header = {
          header: compiled.name,
          operation: compiled.operation,
          ...(compiled.operation === 'remove' ? {} : { value: compiled.value })
        };
        rules.push({
          id: stableRuleId([
            String(profile.id || ''),
            'cookie',
            String(cookie.id || ''),
            String(conditionId(cookie.condition))
          ], usedRuleIds),
          priority: basePriority + index + 1,
          action: {
            type: 'modifyHeaders',
            ...(compiled.direction === 'response'
              ? { responseHeaders: [header] }
              : { requestHeaders: [header] })
          },
          condition
        });
      });

      (profile.csp || []).forEach((rule, index) => {
        if (rule?.enabled === false) return;
        const compiled = cspToHeaderAction(rule);
        if (!compiled) return;
        const condition = buildRequestCondition(compiled.condition, RESOURCE_TYPES);
        if (!condition) return;
        rules.push({
          id: stableRuleId([
            String(profile.id || ''),
            'csp',
            String(rule.id || ''),
            String(conditionId(rule.condition))
          ], usedRuleIds),
          priority: basePriority + index + 1,
          action: {
            type: 'modifyHeaders',
            responseHeaders: [{
              header: compiled.name,
              operation: compiled.operation,
              value: compiled.value
            }]
          },
          condition
        });
      });
    });
    return rules;
  }

  async supportedRules(rules) {
    const check = globalThis.chrome?.declarativeNetRequest?.isRegexSupported
      ?.bind(globalThis.chrome.declarativeNetRequest);
    if (typeof check !== 'function') return rules;

    const result = [];
    for (const rule of rules) {
      const regex = rule.condition?.regexFilter;
      if (!regex) {
        result.push(rule);
        continue;
      }
      try {
        const support = await check({
          regex,
          isCaseSensitive: !!rule.condition.isUrlFilterCaseSensitive
        });
        if (support?.isSupported) result.push(rule);
      } catch (_) {
        // If capability probing itself is unavailable, let updateDynamicRules
        // remain the final validator.
        result.push(rule);
      }
    }
    return result;
  }

  async assertRequestMatchesSupported(matches = []) {
    const check = globalThis.chrome?.declarativeNetRequest?.isRegexSupported
      ?.bind(globalThis.chrome.declarativeNetRequest);
    if (typeof check !== 'function') return;

    for (const match of matches) {
      if (match?.enabled === false) continue;
      const condition = buildRequestCondition(
        normalizeRequestMatch(match),
        RESOURCE_TYPES
      );
      const regex = condition?.regexFilter;
      if (!regex) continue;

      const support = await check({
        regex,
        isCaseSensitive: !!condition.isUrlFilterCaseSensitive
      });
      if (!support?.isSupported) {
        const reason = support?.reason === 'memoryLimitExceeded'
          ? 'Regex is too complex'
          : 'Regex is not supported by Chrome';
        throw new Error(reason);
      }
    }
  }

  async updateNetworkRules() {
    // A rejected update must not poison the queue forever; later edits should
    // still be able to repair the runtime rules.
    this._ruleUpdatePromise = this._ruleUpdatePromise.catch(() => {}).then(async () => {
      const existingRules = await chrome.declarativeNetRequest.getDynamicRules();
      const compiled = this.buildDnrRules(this.getEnabledSets());
      const addRules = await this.supportedRules(compiled);
      const existingById = new Map(existingRules.map(rule => [rule.id, rule]));
      const desiredById = new Map(addRules.map(rule => [rule.id, rule]));
      const removeRuleIds = existingRules
        .filter(rule => {
          const desired = desiredById.get(rule.id);
          return !desired || !sameRule(rule, desired);
        })
        .map(rule => rule.id);
      const changedRules = addRules.filter(rule => {
        const existing = existingById.get(rule.id);
        return !existing || !sameRule(existing, rule);
      });

      if (!removeRuleIds.length && !changedRules.length) return;

      try {
        await chrome.declarativeNetRequest.updateDynamicRules({
          removeRuleIds,
          addRules: changedRules
        });
      } catch (error) {
        // Atomic replacement keeps old rules on failure. Remove only rules that
        // changed or disappeared so stale scope cannot remain active while
        // unrelated Profiles continue working.
        if (removeRuleIds.length) {
          try {
            await chrome.declarativeNetRequest.updateDynamicRules({
              removeRuleIds
            });
          } catch (_) {}
        }
        throw error;
      }
    });
    return this._ruleUpdatePromise;
  }

  buildRuleCondition(scope) {
    if (!scope || scope.type === 'all') {
      return buildRequestCondition(createAllRequestsMatch(), RESOURCE_TYPES);
    }
    if (scope.type === 'domain') {
      return buildRequestCondition(normalizeRequestMatch({
        expression: `*.${String(scope.value || '').replace(/^\*\./, '')}`
      }), RESOURCE_TYPES);
    }
    if (scope.type === 'url_prefix' || scope.type === 'prefix') {
      const value = String(scope.value || '');
      return buildRequestCondition(normalizeRequestMatch({
        expression: value.endsWith('*') ? value : `${value}*`
      }), RESOURCE_TYPES);
    }
    return { resourceTypes: RESOURCE_TYPES };
  }
}
