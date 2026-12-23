/**
 * Контроллер попапа HeaderKit.
 *
 * Держит состояние, общается с service worker и раскладывает данные по
 * компонентам: чипы наборов, список заголовков, условия, плашка состояния.
 */
import { HeaderSet } from '../../core/HeaderSet.js';
import { HeaderReorder } from './HeaderReorder.js';
import {
  createAllRequestsMatch,
  hasConditionConstraints,
  normalizeRequestMatch,
  RequestFilterLimits
} from '../../core/conditions.js';
import {
  serializeSet,
  serializeAllSets,
  allSetsFileName,
  parseTransferFile,
  exportFileName
} from '../../core/transfer.js';
import {
  buildTestResult,
  collectTestJobs,
  evaluateTestLocally,
  hasRegexJobs,
  testConditionKey
} from '../../core/tester.js';
import { ValidationUtils } from '../../core/validation.js';
import { t, applyI18n } from '../../core/i18n.js';
import {
  FEEDBACK_URL,
  ICON,
  hasEffectiveHeaders,
  hasEffectiveExtras,
  uiState,
  findOverridingSet,
  selectorValue
} from './state.js';
import { renderChips, renderSetMenu } from './components/Chips.js';
import { renderHeaderRows } from './components/Headers.js';
import {
  renderRedirectRows,
  renderCookieRows,
  renderCspRows
} from './components/Extras.js';
import { headerOperationError } from '../../core/operations.js';
import { normalizeRedirect, validateRedirect } from '../../core/redirects.js';
import { normalizeCookie, validateCookie } from '../../core/cookies.js';
import { normalizeCsp, validateCsp, buildCspValue } from '../../core/csp.js';
import {
  HEADER_PRESETS,
  getHeaderPreset,
  applyHeaderPreset as mergeHeaderPreset
} from '../../core/presets.js';
import { hasDynamicValue, resolveDynamicValue } from '../../core/dynamicValues.js';
import {
  renderSummary,
  renderConditionRows,
  summaryText,
  conditionTag,
  conditionLabel
} from './components/Conditions.js';
import { noticeText } from './components/Notice.js';

export { hasEffectiveHeaders, findOverridingSet };
export { findOverridingSet as findOverridingProfile };
export const getPopupUiState = uiState;

function clone(value) {
  return JSON.parse(JSON.stringify(value));
}

export class Popup {
  constructor() {
    this.ICON = ICON;
    this.sets = [];
    this.selectedSetId = '';
    this.currentSet = null;
    this.ui = uiState(null);
    this.currentTabUrl = '';
    this.currentTabHost = '';
    this.currentTabRoot = '';

    this.conditionsOpen = false;
    this.testerOpen = false;
    this.testValue = '';
    this.testMethod = 'GET';
    this.testResourceType = 'main_frame';
    this.testInitiatorValue = '';
    this.testSubmitted = false;
    this.testPending = false;
    this.testError = '';
    this.testMatchedConditions = new Set();
    this.testMatchKeys = new Set();
    this.testAutoFireSetIds = new Set();
    this.testResult = null;
    this.expandedConditions = new Set();
    this.expandedHeaders = new Set();
    this.canUndoImport = false;
    this.menuOpen = false;
    this.renamingSet = false;
    this.renameDraft = '';
    this.touchedConditions = new Set();
    this.showNotes = false;
    this.theme = 'system';
    this._confirmedShowNotes = false;
    this._notesRevision = 0;
    this.notesError = '';
    this.reordering = false;
    this.orderHistory = [];
    this.activeTab = 'headers';

    this._initialized = false;
    this._setRevisions = new Map();
    this._lastMutationPromise = Promise.resolve();
    this._pendingHeaderFocus = null;
    this._pendingConditionFocus = null;
    this._testWorker = null;
    this._testTimer = null;
    this._testRunId = 0;

    this.cacheElements();
    this.ready = this.init();
  }

  cacheElements() {
    this.$app = document.getElementById('app');
    this.$setChips = document.getElementById('setChips');
    this.$addSet = document.getElementById('addSetBtn');
    this.$setMenuBtn = document.getElementById('setMenuBtn');
    this.$setRename = document.getElementById('setRename');
    this.$setRenameInput = document.getElementById('setRenameInput');
    this.$setRenameSave = document.getElementById('setRenameSave');
    this.$toggle = document.getElementById('toggleBtn');
    this.$themeBtn = document.getElementById('themeBtn');
    this.$import = document.getElementById('importBtn');
    this.$export = document.getElementById('exportBtn');
    this.$importFile = document.getElementById('importFile');
    this.$notice = document.getElementById('notice');
    this.$noticeText = document.getElementById('noticeText');
    this.$headers = document.getElementById('headers');
    this.$conditionsSection = document.getElementById('conditionsSection');
    this.$conditionsSummary = document.getElementById('conditionsSummary');
    this.$conditionsPanel = document.getElementById('conditionsPanel');
    this.$conditions = document.getElementById('conditions');
    this.$testUrl = document.getElementById('testUrlBtn');
    this.$tester = document.getElementById('urlTester');
    this.$testerInput = document.getElementById('urlTesterInput');
    this.$testerMethod = document.getElementById('urlTesterMethod');
    this.$testerResourceType = document.getElementById('urlTesterResourceType');
    this.$testerInitiator = document.getElementById('urlTesterInitiator');
    this.$testerRun = document.getElementById('urlTesterRun');
    this.$testerResult = document.getElementById('urlTesterResult');
    this.$testerDone = document.getElementById('urlTesterDone');
    this.$addHeader = document.getElementById('addHeaderBtn');
    this.$addCondition = document.getElementById('addConditionBtn');
    this.$presetsBtn = document.getElementById('presetsBtn');
    this.$feedback = document.getElementById('feedbackLink');
    this.$menu = document.getElementById('setMenu');
    this.$reorderBar = document.getElementById('reorderBar');
    this.$reorderDone = document.getElementById('reorderDone');
    this.$reorderUndo = document.getElementById('reorderUndo');
    this.$headerStatus = document.getElementById('headerStatus');
    this.$tabs = document.getElementById('hkTabs');
    this.$redirectsSection = document.getElementById('redirectsSection');
    this.$redirectsList = document.getElementById('redirectsList');
    this.$addRedirect = document.getElementById('addRedirectBtn');
    this.$cookiesSection = document.getElementById('cookiesSection');
    this.$cookiesList = document.getElementById('cookiesList');
    this.$addCookie = document.getElementById('addCookieBtn');
    this.$cspSection = document.getElementById('cspSection');
    this.$cspList = document.getElementById('cspList');
    this.$addCsp = document.getElementById('addCspBtn');
  }

  async init() {
    applyI18n(document);
    await Promise.all([this.ensureSetState(), this.loadCurrentTab()]);
    this.ensureHeaderInput(this.currentSet);
    this.render();
    this.bindEvents();
    globalThis.matchMedia?.('(prefers-color-scheme: dark)')
      ?.addEventListener?.('change', () => {
        if (this.theme === 'system') this.applyTheme();
      });
    this._initialized = true;
    this.updateControlsUI();

    if (FEEDBACK_URL && this.$feedback) {
      this.$feedback.href = FEEDBACK_URL;
      this.$feedback.hidden = false;
    }
  }

  async sendMessage(message) {
    return globalThis.chrome?.runtime?.sendMessage(message);
  }

  async fetchState() {
    try {
      const response = await this.sendMessage({ action: 'getState' });
      if (response?.success && Array.isArray(response.data?.sets)) {
        return response.data;
      }
    } catch (_) {
      // Ниже попробуем прочитать хранилище напрямую.
    }

    try {
      const stored = await globalThis.chrome?.storage?.local?.get?.([
        'sets',
        'uiState'
      ]);
      const sets = Array.isArray(stored?.sets) ? stored.sets : [];
      return {
        sets,
        selectedSetId: stored?.uiState?.selectedSetId || sets[0]?.id || '',
        showNotes: stored?.uiState?.showNotes === true,
        theme: stored?.uiState?.theme || 'system'
      };
    } catch (_) {
      return { sets: [], selectedSetId: '', showNotes: false, theme: 'system' };
    }
  }

  applySetState(state) {
    // Ответ выбора набора может прийти раньше, чем оптимистичное
    // переключение заметок.
    if (!this._notesRevision && typeof state?.showNotes === 'boolean') {
      this.showNotes = state.showNotes;
      this._confirmedShowNotes = state.showNotes;
    }
    this.sets = (state?.sets || []).map(set => {
      const headerSet = new HeaderSet(set);
      this.pruneEmptyExtras(headerSet);
      return headerSet;
    });
    this.selectedSetId = state?.selectedSetId || this.sets[0]?.id || '';
    this.canUndoImport = state?.canUndoImport === true;
    this.theme = ['system', 'light', 'dark'].includes(state?.theme)
      ? state.theme
      : 'system';
    this.currentSet = this.sets.find(set => set.id === this.selectedSetId)
      || this.sets[0] || null;
    if (this.currentSet) this.selectedSetId = this.currentSet.id;
    this.ui = uiState(this.currentSet);
    this.applyTheme();
  }

  isBlankExtraItem(type, item) {
    const condition = item?.condition || {};
    const hasCondition = String(condition.expression || '').trim()
      || hasConditionConstraints(condition);
    if (type === 'redirect') {
      return !String(item?.target || '').trim() && !hasCondition;
    }
    if (type === 'cookie') {
      if (item?.operation === 'remove') return false;
      return !String(item?.name || '').trim()
        && !String(item?.value || '').trim()
        && !hasCondition;
    }
    if (type === 'csp') {
      const hasDirectives = Object.values(item?.directives || {})
        .some(value => String(value || '').trim());
      return !hasDirectives && !String(item?.extra || '').trim() && !hasCondition;
    }
    return false;
  }

  pruneEmptyExtras(set) {
    if (!set) return;
    set.redirects = (set.redirects || [])
      .filter(item => !this.isBlankExtraItem('redirect', item));
    set.cookies = (set.cookies || [])
      .filter(item => !this.isBlankExtraItem('cookie', item));
    set.csp = (set.csp || [])
      .filter(item => !this.isBlankExtraItem('csp', item));
  }

  resolveTheme() {
    if (this.theme === 'light' || this.theme === 'dark') return this.theme;
    return globalThis.matchMedia?.('(prefers-color-scheme: dark)').matches
      ? 'dark'
      : 'light';
  }

  applyTheme() {
    const effective = this.resolveTheme();
    if (this.theme === 'system') {
      document.documentElement.removeAttribute('data-theme');
    } else {
      document.documentElement.setAttribute('data-theme', this.theme);
    }
    if (!this.$themeBtn) return;
    const nextIsLight = effective === 'dark';
    const label = t(nextIsLight ? 'themeSwitchToLight' : 'themeSwitchToDark');
    this.$themeBtn.innerHTML = nextIsLight ? ICON.sun : ICON.moon;
    this.$themeBtn.title = label;
    this.$themeBtn.setAttribute('aria-label', label);
    this.$themeBtn.setAttribute('aria-pressed', String(effective === 'dark'));
  }

  async toggleTheme() {
    const next = this.resolveTheme() === 'dark' ? 'light' : 'dark';
    const previous = this.theme;
    this.theme = next;
    this.applyTheme();
    try {
      const response = await this.sendMessage({
        action: 'setTheme',
        data: { theme: next }
      });
      if (!response?.success) throw new Error('Theme save failed');
    } catch (_) {
      this.theme = previous;
      this.applyTheme();
    }
  }

  async ensureSetState() {
    let state = await this.fetchState();
    if (!state.sets.length) {
      try {
        const response = await this.sendMessage({
          action: 'addSet',
          data: {
            name: 'Без названия',
            active: false,
            headers: []
          }
        });
        if (response?.success) {
          state = {
            ...state,
            sets: [response.data],
            selectedSetId: response.data.id
          };
        }
      } catch (_) {
        // Ниже создадим набор только в памяти.
      }
    }

    if (!state.sets.length) {
      const fallback = new HeaderSet({ name: 'Без названия', active: false, headers: [] });
      state = {
        ...state,
        sets: [fallback.toJSON()],
        selectedSetId: fallback.id
      };
    }
    this.applySetState(state);
  }

  async refreshSetState() {
    const state = await this.fetchState();
    if (state.sets.length) this.applySetState(state);
    return this.currentSet;
  }

  async loadCurrentTab() {
    try {
      const tabs = await globalThis.chrome?.tabs?.query?.({
        active: true,
        currentWindow: true
      });
      const value = tabs?.[0]?.url || '';
      const url = new URL(value);
      if (!/^https?:$/.test(url.protocol)) return;
      this.currentTabUrl = url.href;
      this.currentTabHost = url.hostname;
      const parts = url.hostname.split('.').filter(Boolean);
      this.currentTabRoot = parts.length > 1
        ? parts.slice(-2).join('.')
        : url.hostname;
    } catch (_) {
      // Вкладка может быть служебной или недоступной.
    }
  }

  ensureHeaderInput(set) {
    if (!set || set.headers.length) return;
    set.headers = [{
      name: '', value: '', enabled: true, direction: 'request', operation: 'set'
    }];
  }

  escape(value) {
    return String(value ?? '').replace(/[&<>"']/g, character => ({
      '&': '&amp;',
      '<': '&lt;',
      '>': '&gt;',
      '"': '&quot;',
      '\'': '&#39;'
    })[character]);
  }

  render() {
    if (!this.currentSet) return;
    this.ensureHeaderInput(this.currentSet);
    this.ui = uiState(this.currentSet);
    this.renderChips();
    this.renderHeaders();
    this.renderConditions();
    this.renderExtras();
    this.renderMenu();
    this.updateControlsUI();
  }

  renderChips() {
    if (this.$setChips) this.$setChips.innerHTML = renderChips(this);
    if (this.$setRename) this.$setRename.hidden = !this.renamingSet;
    if (this.$setChips) this.$setChips.hidden = this.renamingSet;
    if (this.$addSet) this.$addSet.hidden = this.renamingSet;
    if (this.$setRenameInput && this.renamingSet) {
      this.$setRenameInput.value = this.renameDraft;
    }
  }

  renderHeaders() {
    if (!this.$headers) return;
    this.headerReorder?.cancel();
    this.$app?.classList.toggle('is-reordering', this.reordering);
    if (this.$reorderBar) this.$reorderBar.hidden = !this.reordering;
    if (this.$reorderUndo) this.$reorderUndo.disabled = !this.orderHistory.length;
    this.$headers.innerHTML = renderHeaderRows(this);

    if (this._pendingHeaderFocus !== null) {
      const id = this._pendingHeaderFocus;
      this._pendingHeaderFocus = null;
      setTimeout(() => {
        this.$headers
          ?.querySelector(`[data-header-id="${selectorValue(id)}"] .hk-name`)
          ?.focus();
      }, 0);
    }
  }

  renderConditions() {
    if (!this.$conditionsSection) return;
    const conditions = this.currentSet?.conditions || [];
    this.$conditionsSection.hidden = !conditions.length
      || (!!this.$tabs && this.activeTab !== 'headers');
    if (!conditions.length) {
      this.conditionsOpen = false;
      this.closeTester(false);
      return;
    }

    if (this.$conditionsSummary) {
      this.$conditionsSummary.setAttribute('aria-expanded', String(this.conditionsOpen));
      this.$conditionsSummary.innerHTML = renderSummary(this);
    }
    if (this.$conditionsPanel) this.$conditionsPanel.hidden = !this.conditionsOpen;
    if (this.$conditions) {
      this.$conditions.innerHTML = this.conditionsOpen ? renderConditionRows(this) : '';
    }
    if (this.$tester) this.$tester.hidden = !this.testerOpen || !this.conditionsOpen;
    if (this.$testUrl) {
      this.$testUrl.hidden = this.testerOpen;
      this.$testUrl.setAttribute('aria-expanded', String(this.testerOpen));
    }
    if (this.$testerInput && this.$testerInput.value !== this.testValue) {
      this.$testerInput.value = this.testValue;
    }
    if (this.$testerMethod && this.$testerMethod.value !== this.testMethod) {
      this.$testerMethod.value = this.testMethod;
    }
    if (this.$testerResourceType
      && this.$testerResourceType.value !== this.testResourceType) {
      this.$testerResourceType.value = this.testResourceType;
    }
    if (this.$testerInitiator
      && this.$testerInitiator.value !== this.testInitiatorValue) {
      this.$testerInitiator.value = this.testInitiatorValue;
    }
    if (this.$testerRun) {
      this.$testerRun.disabled = this.ui.paused
        || !this.testValue.trim()
        || this.testPending;
    }
    this.renderTestResult();

    if (this._pendingConditionFocus !== null) {
      const id = this._pendingConditionFocus;
      this._pendingConditionFocus = null;
      setTimeout(() => {
        this.$conditions
          ?.querySelector(`[data-condition-id="${selectorValue(id)}"] .hk-condition-input`)
          ?.focus();
      }, 0);
    }
  }

  renderExtras() {
    if (!this.currentSet) return;
    const tab = this.activeTab;
    if (this.$tabs) {
      this.$tabs.hidden = false;
      this.$tabs.querySelectorAll('[data-hk-tab]').forEach(button => {
        const active = button.dataset.hkTab === tab;
        button.classList.toggle('is-active', active);
        button.setAttribute('aria-selected', String(active));
      });
      if (this.$headers) this.$headers.hidden = tab !== 'headers';
      if (this.$conditionsSection) {
        const hasConditions = (this.currentSet.conditions || []).length > 0;
        this.$conditionsSection.hidden = tab !== 'headers' || !hasConditions;
      }
      if (this.$redirectsSection) this.$redirectsSection.hidden = tab !== 'redirects';
      if (this.$cookiesSection) this.$cookiesSection.hidden = tab !== 'cookies';
      if (this.$cspSection) this.$cspSection.hidden = tab !== 'csp';
    }
    if (this.$redirectsList) {
      this.$redirectsList.innerHTML = renderRedirectRows(this);
    }
    if (this.$cookiesList) {
      this.$cookiesList.innerHTML = renderCookieRows(this);
    }
    if (this.$cspList) {
      this.$cspList.innerHTML = renderCspRows(this);
    }
    const paused = this.ui.paused || !this._initialized;
    [this.$addRedirect, this.$addCookie, this.$addCsp].forEach(button => {
      if (button) button.disabled = paused;
    });
  }

  renderMenu() {
    if (!this.$menu) return;
    this.$menu.hidden = !this.menuOpen;
    this.$menu.innerHTML = this.menuOpen ? renderSetMenu(this) : '';
  }

  updateControlsUI() {
    if (!this.currentSet) return;
    const state = this.ui;
    this.$app?.classList.toggle('is-paused', state.paused);

    if (this.$notice && this.$noticeText) {
      const text = noticeText(this);
      this.$notice.hidden = !text;
      this.$noticeText.textContent = text;
    }
    if (this.$toggle) {
      this.$toggle.hidden = !state.actionsVisible;
      this.$toggle.disabled = !state.actionsVisible;
      this.$toggle.setAttribute('data-enabled', String(state.enabled));
      this.$toggle.setAttribute('aria-pressed', String(state.enabled));
      this.$toggle.innerHTML = state.enabled
        ? `${ICON.pause}<span>${t('pause')}</span>`
        : `${ICON.play}<span>${t('resume')}</span>`;
    }
    if (this.$export) {
      this.$export.hidden = !state.actionsVisible;
      this.$export.disabled = !state.actionsVisible;
    }
    if (this.$addHeader) this.$addHeader.disabled = !this._initialized || state.paused;
    if (this.$addCondition) {
      const atLimit = (this.currentSet.conditions?.length || 0)
        >= RequestFilterLimits.MAX_FILTERS_PER_PROFILE;
      this.$addCondition.disabled = !this._initialized || state.paused || atLimit;
      if (atLimit) {
        this.$addCondition.title = t('setConditionLimit', RequestFilterLimits.MAX_FILTERS_PER_PROFILE);
      } else {
        this.$addCondition.removeAttribute('title');
      }
    }
    if (this.$conditionsSummary) this.$conditionsSummary.disabled = state.paused;
    if (this.$tabs) {
      const headersTab = this.activeTab === 'headers';
      if (this.$addHeader) {
        this.$addHeader.hidden = !headersTab;
        this.$addHeader.disabled = !this._initialized || state.paused || !headersTab;
      }
      if (this.$addCondition) this.$addCondition.hidden = !headersTab;
      if (this.$presetsBtn) {
        this.$presetsBtn.hidden = !headersTab;
        this.$presetsBtn.disabled = !this._initialized
          || state.paused
          || !headersTab;
      }
    }
    const extrasDisabled = !this._initialized || state.paused;
    const extrasButtons = [
      [this.$addRedirect, 'redirects'],
      [this.$addCookie, 'cookies'],
      [this.$addCsp, 'csp']
    ];
    extrasButtons.forEach(([button, tab]) => {
      if (!button) return;
      const visible = !this.$tabs || this.activeTab === tab;
      button.hidden = !visible;
      button.disabled = extrasDisabled || !visible;
    });
  }

  bindEvents() {
    this.headerReorder = new HeaderReorder(this.$headers, (id, index) =>
      this.moveHeader(id, index)
    );
    this.$reorderDone?.addEventListener('click', () => this.finishHeaderReorder());
    this.$reorderUndo?.addEventListener('click', () => this.undoHeaderOrder());
    this.$addHeader?.addEventListener('click', () => this.addHeader());
    this.$addCondition?.addEventListener('click', () => this.addCondition());
    this.$presetsBtn?.addEventListener('click', () => this.openPresetsDialog());
    this.$addRedirect?.addEventListener('click', () => this.addRedirect());
    this.$addCookie?.addEventListener('click', () => this.addCookie());
    this.$addCsp?.addEventListener('click', () => this.addCsp());
    this.$tabs?.addEventListener('click', event => {
      const tab = event.target.closest('[data-hk-tab]');
      if (!tab) return;
      this.activeTab = tab.dataset.hkTab || 'headers';
      this.render();
      this.updateControlsUI();
    });
    this.bindExtraSection(this.$redirectsList, 'redirect');
    this.bindExtraSection(this.$cookiesList, 'cookie');
    this.bindExtraSection(this.$cspList, 'csp');
    this.$addSet?.addEventListener('click', () => this.createSet());
    this.$toggle?.addEventListener('click', () =>
      this.toggleSet(this.currentSet.id, !this.currentSet.active)
    );
    this.$export?.addEventListener('click', () => this.exportSetJson());
    this.$themeBtn?.addEventListener('click', () => this.toggleTheme());
    this.$import?.addEventListener('click', () => this.$importFile?.click());
    this.$importFile?.addEventListener('change', event =>
      this.handleImportFile(event)
    );
    this.$setMenuBtn?.addEventListener('click', event => {
      event.stopPropagation();
      if (this.menuOpen) {
        this.closeMenu();
        return;
      }
      this.openMenu();
    });
    this.$setRenameSave?.addEventListener('click', () => this.finishRename());

    this.$setChips?.addEventListener('click', event => {
      const chip = event.target.closest('[data-set-id]');
      if (chip) this.selectSet(chip.dataset.setId);
    });

    this.$conditionsSummary?.addEventListener('click', () => {
      this.conditionsOpen = !this.conditionsOpen;
      if (!this.conditionsOpen) this.closeTester(false);
      this.renderConditions();
    });
    this.$testUrl?.addEventListener('click', () => {
      this.testerOpen = true;
      this.testValue = '';
      this.testSubmitted = false;
      this.renderConditions();
      setTimeout(() => this.$testerInput?.focus(), 0);
    });
    this.$testerDone?.addEventListener('click', () => this.closeTester(true));
    this.$testerRun?.addEventListener('click', () => this.runUrlTest());

    this.$headers?.addEventListener('input', event => {
      if (event.target.matches('.hk-note')) {
        this.syncHeadersFromDom();
        this.persistSet(this.currentSet);
        return;
      }
      if (event.target.matches('.hk-name, .hk-value')) {
        if (event.target.matches('.hk-name')) {
          const invalid = !!event.target.value.trim()
            && ValidationUtils.validateHeaderName(event.target.value).length > 0;
          event.target.setAttribute('aria-invalid', String(invalid));
        }
        this.persistCurrentState();
        this.updateHeaderOverrideWarnings();
      }
    });
    this.$headers?.addEventListener('change', event => {
      if (event.target.matches('.hk-toggle')) {
        this.persistCurrentState();
        this.updateHeaderOverrideWarnings();
        return;
      }
      if (event.target.matches('.hk-direction, .hk-operation')) {
        this.syncHeadersFromDom();
        this.persistCurrentState();
        this.updateHeaderOverrideWarnings();
      }
    });
    this.$headers?.addEventListener('click', event => {
      const removeButton = event.target.closest('.hk-remove-header');
      if (removeButton) {
        this.deleteHeader(removeButton.closest('.hk-header-row')?.dataset.headerId);
        return;
      }
      const refreshDynamic = event.target.closest('.hk-refresh-dynamic');
      if (refreshDynamic) {
        this.persistCurrentState();
        this.renderHeaders();
        return;
      }
      const expandButton = event.target.closest('.hk-header-expand');
      if (expandButton) {
        const id = expandButton.closest('.hk-header-row')?.dataset.headerId;
        if (!id) return;
        if (this.expandedHeaders.has(id)) this.expandedHeaders.delete(id);
        else this.expandedHeaders.add(id);
        this.renderHeaders();
        return;
      }
    });
    this.$headers?.addEventListener('keydown', event => {
      if (event.key !== 'Enter') return;
      if (event.target.matches('.hk-name')) {
        event.preventDefault();
        event.target.closest('.hk-header-row')?.querySelector('.hk-value')?.focus();
      } else if (event.target.matches('.hk-value')) {
        event.preventDefault();
        this.addHeader();
      }
    });

    this.$conditions?.addEventListener('input', event => {
      if (event.target.matches('.hk-condition-excluded')) {
        this.handleExcludedInput(event);
        return;
      }
      if (!event.target.matches('.hk-condition-input')) return;
      const row = event.target.closest('.hk-condition-row');
      const id = row?.dataset.conditionId;
      const condition = this.currentSet?.conditions?.find(item => item.id === id);
      const normalized = normalizeRequestMatch({
        ...(condition || {}),
        expression: event.target.value,
        runtimeValidationReason: ''
      });
      this.clearTestResult();
      this.updateCondition(id, {
        expression: event.target.value,
        runtimeValidationReason: ''
      }, true);
      const suggestions = row?.querySelector('.hk-suggestions');
      if (suggestions) suggestions.hidden = !!event.target.value.trim();
      const invalid = !normalized.validation.valid;
      event.target.setAttribute('aria-invalid', String(
        !!event.target.value.trim() && invalid
      ));
      const error = row?.querySelector('.hk-condition-error');
      if (error) {
        error.hidden = !invalid || !normalized.validation.reason;
        error.textContent = invalid ? normalized.validation.reason : '';
      }
      this.updateSummaryOnly();
      this.renderTestResult();
    });
    this.$conditions?.addEventListener('change', event => {
      const row = event.target.closest('.hk-condition-row');
      const id = row?.dataset.conditionId;
      if (!id) return;
      if (event.target.matches('.hk-condition-toggle')) {
        this.updateCondition(id, { enabled: event.target.checked });
        this.renderConditions();
        return;
      }
      if (event.target.matches('.hk-method-check')) {
        const methods = [...row.querySelectorAll('.hk-method-check:checked')]
          .map(input => input.value);
        this.updateCondition(id, { methods }, true);
        this.renderConditions();
        return;
      }
      if (event.target.matches('.hk-resource-check')) {
        const resourceTypes = [...row.querySelectorAll('.hk-resource-check:checked')]
          .map(input => input.value);
        this.updateCondition(id, { resourceTypes }, true);
        this.renderConditions();
        return;
      }
      if (event.target.matches('.hk-condition-party')) {
        this.updateCondition(id, { party: event.target.value }, true);
        this.renderConditions();
      }
    });
    this.$conditions?.addEventListener('click', event => {
      const summary = event.target.closest('.hk-condition-extra-summary');
      if (summary) {
        const row = summary.closest('.hk-condition-row');
        const details = summary.closest('details');
        const id = row?.dataset.conditionId;
        if (id && details) {
          if (details.open) this.expandedConditions.delete(id);
          else this.expandedConditions.add(id);
        }
        return;
      }
      const removeButton = event.target.closest('.hk-remove-condition');
      if (removeButton) {
        this.deleteCondition(removeButton.closest('.hk-condition-row')?.dataset.conditionId);
        return;
      }
      const suggestion = event.target.closest('[data-suggestion]');
      if (!suggestion) return;
      const value = this.conditionSuggestions().find(item =>
        item.id === suggestion.dataset.suggestion
      )?.value;
      const id = suggestion.closest('.hk-condition-row')?.dataset.conditionId;
      if (!value || !id) return;
      this.updateCondition(id, { expression: value }, true);
      this.renderConditions();
      setTimeout(() => {
        const input = this.$conditions?.querySelector(
          `[data-condition-id="${selectorValue(id)}"] .hk-condition-input`
        );
        input?.focus();
        input?.setSelectionRange(input.value.length, input.value.length);
      }, 0);
    });
    this.$conditions?.addEventListener('pointerdown', event => {
      if (event.target.closest('.hk-suggestion')) event.preventDefault();
    });
    this.$conditions?.addEventListener('focusin', event => {
      if (!event.target.matches('.hk-condition-input') || event.target.value.trim()) return;
      const panel = event.target.closest('.hk-condition-row')?.querySelector('.hk-suggestions');
      this.$conditions.querySelectorAll('.hk-suggestions').forEach(item => {
        item.hidden = item !== panel;
      });
      if (panel) panel.hidden = false;
    });

    this.$testerInput?.addEventListener('input', event => {
      this.testValue = event.target.value;
      this.clearTestResult();
      if (this.$testerRun) this.$testerRun.disabled = !this.testValue.trim();
      this.renderTestResult();
    });
    const rerunIfSubmitted = () => {
      if (this.testSubmitted && this.testValue.trim()) {
        this.runUrlTest();
        return;
      }
      this.clearTestResult();
      this.renderTestResult();
    };
    this.$testerMethod?.addEventListener('change', event => {
      this.testMethod = event.target.value;
      rerunIfSubmitted();
    });
    this.$testerResourceType?.addEventListener('change', event => {
      this.testResourceType = event.target.value;
      rerunIfSubmitted();
    });
    this.$testerInitiator?.addEventListener('input', event => {
      this.testInitiatorValue = event.target.value;
      rerunIfSubmitted();
    });
    this.$testerInput?.addEventListener('keydown', event => {
      if (event.key === 'Enter') {
        event.preventDefault();
        this.runUrlTest();
      }
      if (event.key === 'Escape') {
        event.preventDefault();
        this.closeTester(true);
      }
    });

    this.$menu?.addEventListener('click', event => this.handleMenuClick(event));

    document.addEventListener('input', event => {
      if (event.target === this.$setRenameInput) {
        this.renameDraft = event.target.value;
      }
    });
    document.addEventListener('focusout', event => this.handleRenameBlur(event));
    document.addEventListener('keydown', event => this.handleKeydown(event));
    document.addEventListener('pointerdown', event => {
      const path = event.composedPath();
      this.$conditions?.querySelectorAll('.hk-suggestions').forEach(panel => {
        if (!path.includes(panel.closest('.hk-condition-row'))) panel.hidden = true;
      });
    });
    document.addEventListener('click', event => {
      const path = event.composedPath();
      if (path.includes(this.$menu) || path.includes(this.$setMenuBtn)) return;
      if (this.menuOpen) {
        this.menuOpen = false;
        this.renderMenu();
      }
    });
  }

  openMenu() {
    this.menuOpen = true;
    this.renderMenu();
    if (!this.$menu || !this.$setMenuBtn) return;
    const rect = this.$setMenuBtn.getBoundingClientRect();
    this.$menu.style.position = 'fixed';
    this.$menu.style.top = `${Math.round(rect.bottom + 6)}px`;
    this.$menu.style.left = `${Math.max(8, Math.round(rect.right - 200))}px`;
  }

  async handleMenuClick(event) {
    if (event.target.closest('button:disabled')) return;
    if (event.target.closest('.hk-toggle-notes')) {
      await this.setShowNotes(!this.showNotes);
      return;
    }
    if (event.target.closest('.hk-export-all-sets')) {
      this.exportAllSetsJson();
      this.closeMenu();
      return;
    }
    if (event.target.closest('.hk-undo-import')) {
      await this.undoImport();
      return;
    }
    if (event.target.closest('.hk-rename-set')) {
      this.beginRename();
    } else if (event.target.closest('.hk-duplicate-set')) {
      await this.duplicateSet(this.currentSet.id);
    } else if (event.target.closest('.hk-reorder-set')) {
      await this.startHeaderReorder(this.currentSet.id);
    } else if (event.target.closest('.hk-delete-set')) {
      await this.confirmAndDeleteSet(this.currentSet.id);
    }
  }

  handleExcludedInput(event) {
    const row = event.target.closest('.hk-condition-row');
    const id = row?.dataset.conditionId;
    if (!id) return;
    const condition = this.currentSet?.conditions?.find(item => item.id === id);
    const normalized = normalizeRequestMatch({
      ...(condition || {}),
      excludedDomains: event.target.value,
      runtimeValidationReason: ''
    });
    this.clearTestResult();
    this.updateCondition(id, {
      excludedDomains: event.target.value,
      runtimeValidationReason: ''
    }, true);
    const invalid = !normalized.validation.valid;
    event.target.setAttribute('aria-invalid', String(invalid));
    const input = row?.querySelector('.hk-condition-input');
    if (input) input.setAttribute('aria-invalid', String(invalid));
    const error = row?.querySelector('.hk-condition-error');
    if (error) {
      error.hidden = !invalid;
      error.textContent = invalid ? normalized.validation.reason : '';
    }
    this.updateSummaryOnly();
    this.renderTestResult();
  }

  clearTestResult() {
    this.stopTestWorker();
    this.testSubmitted = false;
    this.testPending = false;
    this.testError = '';
    this.testResult = null;
    this.testMatchedConditions.clear();
    this.testMatchKeys.clear();
    this.testAutoFireSetIds = new Set();
    this.$conditions?.querySelectorAll('.hk-condition-row').forEach(row => {
      row.classList.remove('is-match', 'is-miss');
    });
    if (this.$testerRun) {
      this.$testerRun.disabled = this.ui.paused
        || !this.testValue.trim()
        || this.testPending;
    }
  }

  handleRenameBlur(event) {
    if (event.target !== this.$setRenameInput) return;
    const active = this.renamingSet;
    setTimeout(() => {
      if (!active || !this.renamingSet) return;
      if (this.$setRename?.contains(document.activeElement)) return;
      this.finishRename();
    }, 0);
  }

  handleKeydown(event) {
    if (event.target === this.$setRenameInput) {
      if (event.key === 'Enter') {
        event.preventDefault();
        this.finishRename();
        return;
      }
      if (event.key === 'Escape') {
        event.preventDefault();
        this.cancelRename();
        return;
      }
    }
    if (event.key === 'Escape' && this.menuOpen) {
      this.closeMenu();
      this.$setMenuBtn?.focus();
    } else if (event.key === 'Escape' && this.headerReorder?.drag) {
      this.headerReorder.cancel();
    } else if (event.key === 'Escape' && this.reordering) {
      this.finishHeaderReorder();
    } else if (event.key === 'Escape' && this.conditionsOpen) {
      this.conditionsOpen = false;
      this.closeTester(false);
      this.renderConditions();
    }
  }

  async setShowNotes(showNotes) {
    this.syncHeadersFromDom();
    const revision = ++this._notesRevision;
    this.showNotes = showNotes;
    this.notesError = '';
    this.renderHeaders();
    this.renderMenu();
    try {
      const response = await this.sendMessage({
        action: 'setShowNotes', data: { showNotes }
      });
      if (!response?.success) throw new Error(t('notesPrefFailed'));
      this._confirmedShowNotes = showNotes;
    } catch (_) {
      if (revision !== this._notesRevision) return;
      this.syncHeadersFromDom();
      this.showNotes = this._confirmedShowNotes;
      this.notesError = t('notesPrefFailed');
      this.renderHeaders();
      this.renderMenu();
    }
  }

  async startHeaderReorder(id) {
    await this.selectSet(id);
    if (this.currentSet?.id !== id || this.currentSet.headers.length < 2
      || this.ui.paused) return;
    this.syncHeadersFromDom();
    this.reordering = true;
    this.orderHistory = [];
    this.closeMenu();
    this.renderHeaders();
    this.$headers?.querySelector('.hk-header-grip')?.focus();
  }

  finishHeaderReorder() {
    this.reordering = false;
    this.orderHistory = [];
    this.renderHeaders();
    this.$setMenuBtn?.focus();
  }

  moveHeader(id, destination) {
    if (!this.reordering || this.ui.paused) return;
    this.syncHeadersFromDom();
    const ids = this.currentSet.headers.map(header => header.id);
    const from = ids.indexOf(id);
    const to = Math.max(0, Math.min(ids.length - 1, destination));
    if (from < 0 || from === to) return;
    this.orderHistory.push([...ids]);
    ids.splice(from, 1);
    ids.splice(to, 0, id);
    this.saveHeaderOrder(ids, id);
    const announcement = document.getElementById('headerAnnouncement');
    if (announcement) announcement.textContent = t('headerMoved', [to + 1, ids.length]);
  }

  undoHeaderOrder() {
    if (!this.reordering || this.ui.paused) return;
    this.syncHeadersFromDom();
    const ids = this.orderHistory.pop();
    if (ids) this.saveHeaderOrder(ids);
  }

  saveHeaderOrder(ids, focusId) {
    const setId = this.currentSet.id;
    const previous = this.currentSet.headers.map(header => header.id);
    const applyOrder = order => {
      const headers = this.currentSet.headers;
      const byId = new Map(headers.map(header => [header.id, header]));
      this.currentSet.headers = [
        ...order.map(id => byId.get(id)).filter(Boolean),
        ...headers.filter(header => !order.includes(header.id))
      ];
    };
    applyOrder(ids);
    if (this.$headerStatus) this.$headerStatus.textContent = '';
    this.renderHeaders();
    if (focusId) {
      this.$headers?.querySelector(
        `[data-header-id="${selectorValue(focusId)}"] .hk-header-grip`
      )?.focus();
    }
    const mutation = this.persistSet(this.currentSet);
    const revision = this.currentRevision(setId);
    mutation.then(response => {
      if (response?.success || this.currentSet.id !== setId
        || this.currentRevision(setId) !== revision) return;
      applyOrder(previous);
      this.orderHistory = [];
      this.renderHeaders();
      if (this.$headerStatus) this.$headerStatus.textContent = t('orderSaveFailed');
    });
  }

  syncHeadersFromDom() {
    if (!this.$headers || !this.currentSet) return;
    const rows = [...this.$headers.querySelectorAll('.hk-header-row')];
    if (!rows.length) return;
    const existing = new Map(this.currentSet.headers.map(header => [header.id, header]));
    this.currentSet.headers = rows.map(row => {
      const previous = existing.get(row.dataset.headerId);
      const direction = row.querySelector('.hk-direction')?.value
        || previous?.direction || 'request';
      const operation = row.querySelector('.hk-operation')?.value
        || previous?.operation || 'set';
      return {
        ...previous,
        id: row.dataset.headerId,
        name: row.querySelector('.hk-name')?.value || '',
        value: row.querySelector('.hk-value')?.value || '',
        note: row.querySelector('.hk-note')?.value ?? previous?.note ?? '',
        enabled: !!row.querySelector('.hk-toggle')?.checked,
        direction: direction === 'response' ? 'response' : 'request',
        operation: operation === 'append' || operation === 'remove' ? operation : 'set'
      };
    });
  }

  addHeader() {
    if (this.ui.paused) return;
    this.syncHeadersFromDom();
    const headers = this.currentSet.headers;
    headers.push({
      name: '', value: '', enabled: true, direction: 'request', operation: 'set'
    });
    this.currentSet.headers = headers;
    this._pendingHeaderFocus = this.currentSet.headers[headers.length - 1].id;
    this.renderHeaders();
    this.persistSet(this.currentSet);
  }

  deleteHeader(id) {
    if (!id || this.ui.paused) return;
    this.syncHeadersFromDom();
    this.orderHistory = [];
    this.currentSet.headers = this.currentSet.headers.filter(header => header.id !== id);
    this.ensureHeaderInput(this.currentSet);
    this.renderHeaders();
    this.persistSet(this.currentSet);
  }

  extraConfig(type) {
    if (!this.currentSet) return null;
    if (type === 'redirect') {
      return {
        key: 'redirects',
        selector: '[data-redirect-id]',
        idAttr: 'redirectId',
        normalize: normalizeRedirect,
        validate: validateRedirect,
        errorAttr: 'redirectId'
      };
    }
    if (type === 'cookie') {
      return {
        key: 'cookies',
        selector: '[data-cookie-id]',
        idAttr: 'cookieId',
        normalize: normalizeCookie,
        validate: validateCookie,
        errorAttr: 'cookieId'
      };
    }
    if (type === 'csp') {
      return {
        key: 'csp',
        selector: '[data-csp-id]',
        idAttr: 'cspId',
        normalize: normalizeCsp,
        validate: validateCsp,
        errorAttr: 'cspId'
      };
    }
    return null;
  }

  normalizeItemCondition(condition, expression) {
    const source = condition || {};
    const base = {
      id: source.id,
      enabled: source.enabled !== false,
      typeOverride: source.typeOverride || null,
      expression,
      methods: source.methods,
      resourceTypes: source.resourceTypes,
      party: source.party,
      excludedDomains: source.excludedDomains
    };
    return String(expression || '').trim() || hasConditionConstraints(base)
      ? normalizeRequestMatch({ ...base, runtimeValidationReason: '' })
      : createAllRequestsMatch(base);
  }

  refreshExtraFeedback(type, item, row) {
    if (!row) return;
    let error = '';
    if (type === 'csp') {
      const rule = normalizeCsp(item);
      error = validateCsp(rule);
      const preview = row.querySelector('.hk-csp-preview-value');
      if (preview) preview.textContent = buildCspValue(rule);
    } else if (type === 'cookie') {
      const cookie = normalizeCookie(item);
      error = cookie.operation === 'remove' ? '' : validateCookie(cookie);
    } else {
      error = validateRedirect(normalizeRedirect(item));
    }
    row.classList.toggle('is-invalid', !!error);
    const errorEl = row.querySelector('.hk-item-error');
    if (errorEl) {
      errorEl.hidden = !error;
      errorEl.textContent = error;
    }
  }

  bindExtraSection(container, type) {
    if (!container) return;
    const config = this.extraConfig(type);
    container.addEventListener('input', event =>
      this.handleExtraField(type, config, event)
    );
    container.addEventListener('change', event =>
      this.handleExtraField(type, config, event)
    );
    container.addEventListener('click', event => {
      const id = event.target.closest('.hk-remove-redirect, .hk-remove-cookie, .hk-remove-csp')
        ?.closest(config.selector)?.dataset[config.idAttr];
      if (!id) return;
      this.deleteExtra(type, id);
    });
  }

  handleExtraField(type, config, event) {
    const row = event.target.closest(config.selector);
    if (!row || !this.currentSet || this.ui.paused) return;
    const field = event.target.dataset.field;
    if (!field) return;
    const id = row.dataset[config.idAttr];
    const list = this.currentSet[config.key] || [];
    const index = list.findIndex(item => item.id === id);
    if (index < 0) return;
    const raw = { ...list[index] };
    let value;
    if (event.target.type === 'checkbox') value = event.target.checked;
    else value = event.target.value;
    if (field === 'condition') {
      raw.condition = this.normalizeItemCondition(raw.condition, value);
    } else if (['methods', 'resourceTypes', 'party', 'excludedDomains'].includes(field)) {
      raw.condition = this.normalizeItemCondition(
        { ...(raw.condition || {}), [field]: value },
        raw.condition?.expression || ''
      );
    } else if (field.startsWith('directive:')) {
      const name = field.slice('directive:'.length);
      const directives = { ...(raw.directives || {}) };
      if (String(value || '').trim()) directives[name] = value;
      else delete directives[name];
      raw.directives = directives;
    } else {
      raw[field] = value;
    }
    const item = config.normalize(raw);
    list[index] = item;
    this.currentSet[config.key] = list;
    this.persistCurrentState();
    const rerender = type === 'cookie'
      && event.type === 'change'
      && (field === 'direction' || field === 'operation');
    if (rerender) {
      this.renderExtras();
    } else {
      this.refreshExtraFeedback(type, item, row);
    }
  }

  addRedirect() {
    if (this.ui.paused || !this.currentSet) return;
    const redirects = [...(this.currentSet.redirects || []), normalizeRedirect({})];
    this.currentSet.redirects = redirects;
    this.renderExtras();
    setTimeout(() => {
      const rows = this.$redirectsList?.querySelectorAll('.hk-redirect-row');
      rows?.[rows.length - 1]?.querySelector('.hk-redirect-target')?.focus();
    }, 0);
  }

  addCookie() {
    if (this.ui.paused || !this.currentSet) return;
    const cookie = normalizeCookie({ direction: 'request', operation: 'set' });
    this.currentSet.cookies = [...(this.currentSet.cookies || []), cookie];
    this.renderExtras();
    setTimeout(() => {
      this.$cookiesList?.querySelector('[data-cookie-id] .hk-cookie-name')?.focus();
    }, 0);
  }

  addCsp() {
    if (this.ui.paused || !this.currentSet) return;
    const rule = normalizeCsp({ mode: 'enforce', directives: { 'default-src': '\'self\'' } });
    this.currentSet.csp = [...(this.currentSet.csp || []), rule];
    this.renderExtras();
    this.persistCurrentState();
    setTimeout(() => {
      this.$cspList?.querySelector('[data-csp-id] .hk-csp-directive')?.focus();
    }, 0);
  }

  deleteExtra(type, id) {
    if (!id || this.ui.paused || !this.currentSet) return;
    const config = this.extraConfig(type);
    this.currentSet[config.key] = (this.currentSet[config.key] || [])
      .filter(item => item.id !== id);
    this.renderExtras();
    this.persistSet(this.currentSet);
  }

  addCondition() {
    if (this.ui.paused) return;
    if ((this.currentSet.conditions?.length || 0) >= RequestFilterLimits.MAX_FILTERS_PER_PROFILE) {
      return;
    }
    const conditions = this.currentSet.conditions || [];
    conditions.push(normalizeRequestMatch({ expression: '', enabled: true }));
    this.currentSet.conditions = conditions;
    this.conditionsOpen = true;
    this.testerOpen = false;
    this.testValue = '';
    this.testSubmitted = false;
    this._pendingConditionFocus = this.currentSet.conditions[conditions.length - 1].id;
    this.renderConditions();
    this.persistSet(this.currentSet);
  }

  updateCondition(id, changes, touched = false) {
    if (!id || this.ui.paused) return;
    const conditions = (this.currentSet.conditions || []).map(condition =>
      condition.id === id ? normalizeRequestMatch({ ...condition, ...changes }) : condition
    );
    this.currentSet.conditions = conditions;
    if (touched) this.touchedConditions.add(id);
    this.testSubmitted = false;
    this.updateHeaderOverrideWarnings();
    this.persistSet(this.currentSet);
  }

  deleteCondition(id) {
    if (!id || this.ui.paused) return;
    this.currentSet.conditions = (this.currentSet.conditions || [])
      .filter(condition => condition.id !== id);
    this.touchedConditions.delete(id);
    this.testSubmitted = false;
    if (!this.currentSet.conditions.length) {
      this.conditionsOpen = false;
      this.closeTester(false);
    }
    this.renderConditions();
    this.persistSet(this.currentSet);
  }

  updateSummaryOnly() {
    if (!this.$conditionsSummary) return;
    const value = this.$conditionsSummary.querySelector('.hk-cond-value');
    if (value) value.textContent = summaryText(this);
    const tag = this.$conditionsSummary.querySelector('.hk-tag');
    if (tag) tag.outerHTML = conditionTag(this);
  }

  conditionSuggestions() {
    if (!this.currentTabUrl) return [];
    const items = [{
      id: 'host',
      label: t('currentHost'),
      value: this.currentTabHost
    }];
    if (this.currentTabRoot) {
      items.push({
        id: 'domain',
        label: t('domainAndSubdomains'),
        value: `*.${this.currentTabRoot}`
      });
    }
    items.push({
      id: 'prefix',
      label: t('currentUrlPrefix'),
      value: `${this.currentTabUrl}*`
    });
    return items;
  }

  findOverriding(setId, header) {
    return findOverridingSet(this.sets, setId, header);
  }

  updateHeaderOverrideWarnings() {
    if (!this.$headers || !this.currentSet) return;
    this.currentSet.headers.forEach(header => {
      const row = this.$headers.querySelector(
        `[data-header-id="${selectorValue(header.id)}"]`
      );
      const warning = row?.querySelector('.hk-override');
      const operationError = row?.querySelector('.hk-op-error');
      const overriding = this.findOverriding(this.currentSet.id, header);
      if (row) row.classList.toggle('is-overridden', !!overriding);
      if (warning) {
        warning.hidden = !overriding;
        warning.textContent = overriding
          ? t('overriddenBy', overriding.name)
          : '';
      }
      const opError = headerOperationError(
        header.direction,
        header.operation,
        header.name
      );
      if (row) row.classList.toggle('is-invalid-op', !!opError);
      if (operationError) {
        operationError.hidden = !opError;
        operationError.textContent = opError;
      }
      const dynamic = row?.querySelector('.hk-header-dynamic');
      if (dynamic) {
        const active = header.operation !== 'remove'
          && hasDynamicValue(header.value);
        dynamic.hidden = !active;
        const preview = dynamic.querySelector('.hk-dynamic-value');
        if (preview) {
          preview.textContent = active ? resolveDynamicValue(header.value) : '';
        }
        const refresh = dynamic.querySelector('.hk-refresh-dynamic');
        if (refresh) refresh.hidden = !active;
      }
    });
  }

  normalizedTestUrl(value) {
    const candidate = String(value || '').trim();
    if (!candidate
      || candidate.length > RequestFilterLimits.MAX_TEST_URL_LENGTH
      || /\s/.test(candidate)) return null;
    const withProtocol = /^[a-z][a-z0-9+.-]*:\/\//i.test(candidate)
      ? candidate
      : `https://${candidate}`;
    try {
      const url = new URL(withProtocol);
      return /^https?:$/.test(url.protocol) && url.hostname ? url.href : null;
    } catch (_) {
      return null;
    }
  }

  validTestUrl(value) {
    return !!this.normalizedTestUrl(value);
  }

  stopTestWorker() {
    if (this._testTimer) {
      clearTimeout(this._testTimer);
      this._testTimer = null;
    }
    this._testWorker?.terminate();
    this._testWorker = null;
  }

  testerRequest(testUrl) {
    const initiatorUrl = this.normalizedTestUrl(this.testInitiatorValue);
    return {
      url: testUrl,
      method: this.testMethod,
      resourceType: this.testResourceType,
      initiatorUrl: initiatorUrl || ''
    };
  }

  applyTestResult(result) {
    this.testResult = result;
    const currentIds = new Set(
      (this.currentSet?.conditions || []).map(condition => condition.id)
    );
    this.testMatchedConditions = new Set(
      (result?.firedSets || [])
        .filter(set => set.id === this.currentSet?.id)
        .flatMap(set => set.matchedConditionIds || [])
        .filter(id => currentIds.has(id))
    );
  }

  runTestSynchronously(testUrl, request) {
    const evaluated = evaluateTestLocally(this.sets, request);
    if (evaluated.regexUnsupported) {
      this.testPending = false;
      this.testError = t('regexTestingUnavailable');
      this.testResult = null;
      this.renderConditions();
      return;
    }
    this.testPending = false;
    this.applyTestResult(evaluated);
    this.renderConditions();
  }

  markTestTimeout(conditionId, setId) {
    const reason = t('filterTooComplex');
    const targetId = setId || this.currentSet.id;
    const set = this.sets.find(item => item.id === targetId);
    if (conditionId && set) {
      set.conditions = (set.conditions || []).map(condition =>
        condition.id === conditionId
          ? normalizeRequestMatch({ ...condition, runtimeValidationReason: reason })
          : condition
      );
      if (set.id === this.currentSet.id) {
        this.touchedConditions.add(conditionId);
        this.persistSet(this.currentSet);
      }
    }
    this.testPending = false;
    this.testError = reason;
    this.renderConditions();
  }

  runUrlTest() {
    if (!this.testerOpen || !this.testValue.trim()) return;
    this.stopTestWorker();
    this.testSubmitted = true;
    this.testPending = false;
    this.testError = '';
    this.testResult = null;
    this.testMatchedConditions.clear();
    this.testMatchKeys.clear();
    this.testAutoFireSetIds = new Set();

    const testUrl = this.normalizedTestUrl(this.testValue);
    if (!testUrl) {
      this.renderConditions();
      return;
    }
    const request = this.testerRequest(testUrl);
    const { jobs, autoFireSetIds } = collectTestJobs(this.sets);
    if (!jobs.length) {
      this.testPending = false;
      this.applyTestResult(buildTestResult(this.sets, {
        matchedKeys: new Set(),
        autoFireSetIds
      }));
      this.renderConditions();
      return;
    }
    if (!hasRegexJobs(jobs)) {
      this.runTestSynchronously(testUrl, request);
      return;
    }

    const WorkerClass = globalThis.Worker;
    const workerUrl = globalThis.chrome?.runtime?.getURL?.('worker.js');
    if (typeof WorkerClass !== 'function' || !workerUrl) {
      this.runTestSynchronously(testUrl, request);
      return;
    }

    const runId = ++this._testRunId;
    let activeJob = null;
    try {
      this._testWorker = new WorkerClass(workerUrl);
    } catch (_) {
      this.runTestSynchronously(testUrl, request);
      return;
    }

    this.testPending = true;
    this._testAutoFireSetIds = autoFireSetIds;
    this._testWorker.onmessage = event => {
      const message = event.data || {};
      if (message.runId !== runId) return;
      if (message.type === 'started') {
        activeJob = { filterId: message.filterId, setId: message.setId };
        if (this._testTimer) clearTimeout(this._testTimer);
        this._testTimer = setTimeout(() => {
          const timedOut = activeJob;
          this.stopTestWorker();
          this.markTestTimeout(timedOut?.filterId, timedOut?.setId);
        }, RequestFilterLimits.REGEX_TEST_TIMEOUT_MS);
        return;
      }
      if (message.type === 'result') {
        if (this._testTimer) {
          clearTimeout(this._testTimer);
          this._testTimer = null;
        }
        if (message.matches) {
          this.testMatchKeys.add(testConditionKey(
            message.setId || this.currentSet.id,
            message.filterId
          ));
        }
        activeJob = null;
        return;
      }
      if (message.type === 'done') {
        this.stopTestWorker();
        this.testPending = false;
        this.applyTestResult(buildTestResult(this.sets, {
          matchedKeys: this.testMatchKeys,
          autoFireSetIds: this._testAutoFireSetIds || new Set()
        }));
        this.renderConditions();
      }
    };
    this._testWorker.onerror = () => {
      this.stopTestWorker();
      this.markTestTimeout(activeJob?.filterId, activeJob?.setId);
    };
    this._testWorker.postMessage({
      runId,
      candidateUrl: testUrl,
      request,
      sets: this.sets.map(set => ({
        id: set.id,
        active: set.active,
        conditions: set.conditions,
        redirects: set.redirects,
        cookies: set.cookies,
        csp: set.csp
      }))
    });
    this.renderConditions();
  }

  testConditionText(set, conditionId) {
    const condition = (set?.conditions || []).find(item => item.id === conditionId);
    return condition ? conditionLabel(condition) : t('testerConditionAllRequests');
  }

  renderTestResult() {
    if (!this.$testerResult || !this.$testerInput) return;
    this.$testerResult.className = 'hk-tester-result';
    this.$testerInput.setAttribute('aria-invalid', 'false');
    if (!this.testSubmitted) {
      this.$testerResult.hidden = true;
      this.$testerResult.innerHTML = '';
      return;
    }
    this.$testerResult.hidden = false;
    if (this.testPending) {
      this.$testerResult.textContent = t('testing');
      return;
    }
    if (this.testError) {
      this.$testerResult.classList.add('is-miss');
      this.$testerResult.textContent = this.testError;
      return;
    }
    if (this.testValue.trim().length > RequestFilterLimits.MAX_TEST_URL_LENGTH) {
      this.$testerInput.setAttribute('aria-invalid', 'true');
      this.$testerResult.textContent = t('testUrlTooLong', RequestFilterLimits.MAX_TEST_URL_LENGTH);
      return;
    }
    if (!this.validTestUrl(this.testValue)) {
      this.$testerInput.setAttribute('aria-invalid', 'true');
      this.$testerResult.textContent = t('enterValidUrl');
      return;
    }
    const result = this.testResult || {
      firedSets: [],
      finalHeaders: [],
      conflicts: [],
      matchedCount: 0
    };
    const fired = result.firedSets || [];
    const count = result.matchedCount || 0;
    const hasAnyMatch = fired.length > 0;
    this.$testerResult.classList.add(hasAnyMatch ? 'is-match' : 'is-miss');

    let status;
    if (!hasAnyMatch) status = t('noRuleMatches');
    else if (count === 0) status = t('matchesAllRequests');
    else status = count === 1 ? t('matchedByOne') : t('matchedByMany', count);

    const escape = value => this.escape(value);
    const sections = [];
    sections.push(`<div class="hk-tester-status">${escape(status)}</div>`);

    if (fired.length) {
      const items = fired.map(set => {
        const allSet = this.sets.find(item => item.id === set.id);
        const conditionTexts = (set.matchedConditionIds || [])
          .map(id => this.testConditionText(allSet, id));
        const sub = conditionTexts.length
          ? `<span class="hk-tester-sub">${escape(conditionTexts.join(' · '))}</span>`
          : '';
        const operationLabel = header => {
          if (header.operation === 'append') return ` (${t('operationAppend')})`;
          if (header.operation === 'remove') return ` (${t('operationRemove')})`;
          return '';
        };
        const headers = (set.headers || []).length
          ? `<span class="hk-tester-headers">${set.headers.map(header =>
            `<span>${escape(header.direction === 'response'
              ? t('responseDirection') : t('requestDirection'))}: ${escape(header.name)}: ${escape(header.value)}${escape(operationLabel(header))}</span>`
          ).join('')}</span>`
          : '';
        const redirects = (set.redirects || []).length
          ? `<span class="hk-tester-headers">${set.redirects.map(redirect =>
            `<span>${escape(t('tabRedirects'))}: ${escape(redirect.target)}</span>`
          ).join('')}</span>`
          : '';
        const cookies = (set.cookies || []).length
          ? `<span class="hk-tester-headers">${set.cookies.map(cookie =>
            `<span>${escape(cookie.direction === 'response'
              ? t('responseDirection') : t('requestDirection'))}: ${escape(cookie.name)}: ${escape(cookie.value)}${escape(operationLabel(cookie))}</span>`
          ).join('')}</span>`
          : '';
        const csp = (set.csp || []).length
          ? `<span class="hk-tester-headers">${set.csp.map(rule =>
            `<span>${escape(rule.header)}: ${escape(rule.value)}</span>`
          ).join('')}</span>`
          : '';
        return `<li><strong>${escape(set.name)}</strong>${sub}${headers}${redirects}${cookies}${csp}</li>`;
      }).join('');
      sections.push(`
        <div class="hk-tester-section">
          <div class="hk-tester-section-title">${escape(t('testerFiredSets'))}</div>
          <ul class="hk-tester-list">${items}</ul>
        </div>`);
    }

    const finalHeaders = result.finalHeaders || [];
    const finalItems = finalHeaders.length
      ? `<ul class="hk-tester-list">${finalHeaders.map(header => {
        const operation = header.operation === 'append'
          ? ` (${t('operationAppend')})`
          : header.operation === 'remove' ? ` (${t('operationRemove')})` : '';
        return `<li>${escape(header.direction === 'response'
          ? t('responseDirection') : t('requestDirection'))}: ${escape(header.name)}: ${escape(header.value)}${escape(operation)}
          <span class="hk-tester-sub">${escape(header.setName || '')}</span></li>`;
      }).join('')}</ul>`
      : `<div class="hk-tester-note">${escape(t('testerNoHeaders'))}</div>`;
    sections.push(`
      <div class="hk-tester-section">
        <div class="hk-tester-section-title">${escape(t('testerFinalHeaders'))}</div>
        ${finalItems}
      </div>`);

    const conflicts = result.conflicts || [];
    const conflictItems = conflicts.length
      ? `<ul class="hk-tester-list">${conflicts.map(conflict =>
        `<li class="hk-tester-conflict">${escape(t('testerConflictLine', [
          conflict.name,
          conflict.previousSetName || '',
          conflict.previousValue,
          conflict.winnerSetName || '',
          conflict.winnerValue
        ]))}</li>`
      ).join('')}</ul>`
      : `<div class="hk-tester-note">${escape(t('testerNoConflicts'))}</div>`;
    sections.push(`
      <div class="hk-tester-section">
        <div class="hk-tester-section-title">${escape(t('testerConflicts'))}</div>
        ${conflictItems}
      </div>`);

    this.$testerResult.innerHTML = sections.join('');
  }

  closeTester(focusButton) {
    this.stopTestWorker();
    this.testerOpen = false;
    this.testValue = '';
    this.testSubmitted = false;
    this.testPending = false;
    this.testError = '';
    this.testResult = null;
    this.testMatchedConditions.clear();
    this.testMatchKeys.clear();
    this.testAutoFireSetIds = new Set();
    if (this.$tester) this.$tester.hidden = true;
    if (this.$testUrl && this.currentSet?.conditions.length && this.conditionsOpen) {
      this.$testUrl.hidden = false;
      this.$testUrl.setAttribute('aria-expanded', 'false');
    }
    if (focusButton) setTimeout(() => this.$testUrl?.focus(), 0);
  }

  resetSetView() {
    this.expandedHeaders.clear();
    this.reordering = false;
    this.orderHistory = [];
    this.headerReorder?.cancel();
    if (this.$headerStatus) this.$headerStatus.textContent = '';
    this.conditionsOpen = false;
    this.closeTester(false);
    this.touchedConditions.clear();
  }

  closeMenu() {
    this.menuOpen = false;
    this.renderMenu();
  }

  async selectSet(id) {
    if (!id || id === this.selectedSetId) {
      this.closeMenu();
      return;
    }
    try {
      const response = await this.sendMessage({
        action: 'selectSet',
        data: { id }
      });
      if (response?.success && response.data?.sets) {
        this.applySetState(response.data);
      } else {
        this.selectedSetId = id;
        this.currentSet = this.sets.find(set => set.id === id) || this.currentSet;
      }
      this.resetSetView();
      this.closeMenu();
      this.render();
    } catch (error) {
      console.warn(error?.message || 'Could not select set');
    }
  }

  beginRename() {
    if (!this.currentSet) return;
    this.renamingSet = true;
    this.renameDraft = this.currentSet.name;
    this.closeMenu();
    this.renderChips();
    setTimeout(() => {
      this.$setRenameInput?.focus();
      this.$setRenameInput?.select();
    }, 0);
  }

  finishRename() {
    if (!this.renamingSet || !this.currentSet) return;
    const nextName = this.renameDraft.trim();
    const changed = !!nextName && nextName !== this.currentSet.name;
    if (changed) this.currentSet.name = nextName;
    this.renamingSet = false;
    this.renameDraft = '';
    this.renderChips();
    if (changed) this.persistSet(this.currentSet);
  }

  cancelRename() {
    this.renamingSet = false;
    this.renameDraft = '';
    this.renderChips();
  }

  async createSet() {
    try {
      const response = await this.sendMessage({ action: 'createSet' });
      if (!response?.success) throw new Error(response?.error || 'Не удалось создать набор');
      await this.refreshSetState();
      this.resetSetView();
      this.render();
      this.beginRename();
    } catch (error) {
      console.warn(error?.message || 'Не удалось создать набор');
    }
  }

  async duplicateSet(id) {
    try {
      const response = await this.sendMessage({
        action: 'duplicateSet',
        data: { id }
      });
      if (!response?.success) throw new Error(response?.error || 'Не удалось дублировать набор');
      await this.refreshSetState();
      this.resetSetView();
      this.render();
      this.beginRename();
    } catch (error) {
      console.warn(error?.message || 'Не удалось дублировать набор');
    }
  }

  async confirmAndDeleteSet(id) {
    const set = this.sets.find(item => item.id === id);
    if (!set) return;
    const hasContent = (set.conditions || []).length
      || set.headers.some(header =>
        String(header.name || '').trim() || String(header.value || '').trim()
        || String(header.note || '').trim()
      );
    if (hasContent) {
      const confirmed = await this.confirmDialog({
        title: t('deleteDialogTitle', set.name),
        body: set.active ? t('deleteDialogBodyActive') : t('deleteDialogBody')
      });
      if (!confirmed) return;
    }
    try {
      const response = await this.sendMessage({
        action: 'deleteSet',
        data: { id }
      });
      if (!response?.success) throw new Error(response?.error || 'Не удалось удалить набор');
      if (response.data?.state) {
        this.applySetState(response.data.state);
      } else {
        await this.refreshSetState();
      }
      this.resetSetView();
      this.closeMenu();
      this.render();
    } catch (error) {
      console.warn(error?.message || 'Не удалось удалить набор');
    }
  }

  async toggleSet(id, active) {
    const set = this.sets.find(item => item.id === id);
    if (!set) return;
    const previous = set.active;
    set.active = !!active;
    if (!active && id === this.selectedSetId) {
      this.reordering = false;
      this.orderHistory = [];
      this.conditionsOpen = false;
      this.closeTester(false);
    }
    const revision = this.nextRevision(id);
    this.render();

    const mutation = Promise.resolve(this.sendMessage({
      action: 'toggleSet',
      data: { id, enabled: !!active }
    })).then(response => {
      if (revision !== this.currentRevision(id)) return response;
      if (response?.success) {
        this.replaceSet(response.data);
      } else {
        set.active = previous;
        console.warn(response?.error || 'Не удалось переключить набор');
      }
      this.render();
      return response;
    }).catch(error => {
      if (revision === this.currentRevision(id)) {
        set.active = previous;
        this.render();
      }
      console.warn(error?.message || 'Не удалось переключить набор');
    });
    this._lastMutationPromise = mutation;
    await mutation;
  }

  downloadJson(fileName, text) {
    const blob = new Blob([text], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = fileName;
    link.hidden = true;
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL?.(url), 0);
  }

  exportSetJson() {
    if (!this.currentSet) return false;
    const text = serializeSet(this.currentSet);
    this.downloadJson(exportFileName(this.currentSet.name), text);
    if (this.$headerStatus) this.$headerStatus.textContent = t('exported');
    this.showButtonFeedback(this.$export, t('exported'), true);
    return true;
  }

  exportAllSetsJson() {
    if (!this.sets.length) return false;
    const text = serializeAllSets(this.sets);
    this.downloadJson(allSetsFileName(), text);
    if (this.$headerStatus) this.$headerStatus.textContent = t('exported');
    return true;
  }

  importConflictDialog(names) {
    return new Promise(resolve => {
      const overlay = document.createElement('div');
      overlay.className = 'hk-overlay';
      const rows = names.map(name => {
        const key = name.trim().toLowerCase();
        return `
          <label class="hk-import-conflict-row">
            <span class="hk-import-conflict-name">${this.escape(name)}</span>
            <select class="hk-input hk-import-resolution" data-conflict-key="${this.escape(key)}">
              <option value="replace">${t('importConflictReplace')}</option>
              <option value="rename" selected>${t('importConflictRename')}</option>
              <option value="copy">${t('importConflictCopy')}</option>
            </select>
          </label>
        `;
      }).join('');
      overlay.innerHTML = `
        <div class="hk-modal hk-import-conflicts" role="dialog" aria-modal="true">
          <h2>${t('importConflictTitle')}</h2>
          <p>${t('importConflictBody')}</p>
          ${rows}
          <div class="hk-modal-actions">
            <button class="hk-modal-button" data-action="cancel" type="button">${t('importCancel')}</button>
            <button class="hk-modal-button" data-action="confirm" type="button">${t('importConfirm')}</button>
          </div>
        </div>
      `;
      document.body.appendChild(overlay);
      const finish = value => {
        overlay.remove();
        resolve(value);
      };
      overlay.addEventListener('click', event => {
        if (event.target === overlay) return finish(null);
        const action = event.target.closest('[data-action]')?.dataset.action;
        if (!action) return;
        if (action === 'cancel') return finish(null);
        const resolutions = {};
        overlay.querySelectorAll('.hk-import-resolution').forEach(select => {
          resolutions[select.dataset.conflictKey] = select.value;
        });
        finish(resolutions);
      });
      overlay.addEventListener('keydown', event => {
        if (event.key === 'Escape') finish(null);
      });
      setTimeout(() => overlay.querySelector('.hk-import-resolution')?.focus(), 0);
    });
  }

  async importSetText(text) {
    const parsed = parseTransferFile(text);
    if (parsed.kind === 'set') {
      const response = await this.sendMessage({
        action: 'importSet',
        data: this.setSnapshot(parsed.set)
      });
      if (!response?.success) {
        throw new Error(response?.error || t('importFailed'));
      }
      await this.refreshSetState();
      this.resetSetView();
      this.closeMenu();
      this.render();
      return response.data;
    }

    const existingKeys = new Set(this.sets.map(set => set.name.trim().toLowerCase()));
    const conflictNames = [];
    const seenConflicts = new Set();
    parsed.sets.forEach(set => {
      const key = set.name.trim().toLowerCase();
      if (!existingKeys.has(key) || seenConflicts.has(key)) return;
      seenConflicts.add(key);
      conflictNames.push(set.name);
    });

    let resolutions = {};
    if (conflictNames.length) {
      const chosen = await this.importConflictDialog(conflictNames);
      if (!chosen) return { canceled: true, importedCount: 0 };
      resolutions = chosen;
    }

    const response = await this.sendMessage({
      action: 'importSets',
      data: {
        sets: parsed.sets.map(set => this.setSnapshot(set)),
        resolutions
      }
    });
    if (!response?.success) {
      throw new Error(response?.error || t('importFailed'));
    }
    if (response.data?.sets) this.applySetState(response.data);
    else await this.refreshSetState();
    this.resetSetView();
    this.closeMenu();
    this.render();
    return { importedCount: parsed.sets.length };
  }

  async undoImport() {
    try {
      const response = await this.sendMessage({ action: 'undoImport' });
      if (!response?.success) {
        throw new Error(response?.error || t('importUndoFailed'));
      }
      if (response.data?.sets) this.applySetState(response.data);
      else await this.refreshSetState();
      this.resetSetView();
      this.closeMenu();
      this.render();
      if (this.$headerStatus) this.$headerStatus.textContent = t('importUndone');
    } catch (error) {
      const message = error?.message || t('importUndoFailed');
      console.warn(message);
      if (this.$headerStatus) this.$headerStatus.textContent = message;
    }
  }

  handleImportFile(event) {
    const input = event.target;
    const file = input?.files?.[0];
    if (input) input.value = '';
    if (!file) return;
    const fail = error => {
      const message = error?.message || t('importFailed');
      console.warn(message);
      if (this.$headerStatus) this.$headerStatus.textContent = message;
      this.showButtonFeedback(this.$import, t('importFailed'), false);
    };
    Promise.resolve()
      .then(() => typeof file.text === 'function'
        ? file.text()
        : new Response(file).text())
      .then(text => this.importSetText(text))
      .then(result => {
        if (result?.canceled) return;
        const count = result?.importedCount ?? (result ? 1 : 0);
        const message = count > 1 ? t('importedSets', count) : t('imported');
        if (this.$headerStatus) this.$headerStatus.textContent = message;
        this.showButtonFeedback(this.$import, message, true);
      })
      .catch(fail);
  }

  setSnapshot(set) {
    return {
      ...set.toJSON(),
      enabled: set.active,
      headers: clone(set.headers),
      conditions: clone(set.conditions),
      redirects: clone(set.redirects || []),
      cookies: clone(set.cookies || []),
      csp: clone(set.csp || [])
    };
  }

  persistCurrentState() {
    this.syncHeadersFromDom();
    const previousActive = this.currentSet.active;
    if (!previousActive && (hasEffectiveHeaders(this.currentSet.headers)
      || hasEffectiveExtras(this.currentSet))) {
      this.currentSet.active = true;
    }
    this.updateControlsUI();
    return this.persistSet(this.currentSet, previousActive);
  }

  persistSet(set, previousActive = set.active) {
    const id = set.id;
    const snapshot = this.setSnapshot(set);
    const revision = this.nextRevision(id);
    const mutation = Promise.resolve(this.sendMessage({
      action: 'updateSet',
      data: { id, config: snapshot }
    })).then(response => {
      if (revision !== this.currentRevision(id)) return response;
      if (response?.success) {
        this.replaceSet(response.data);
      } else {
        set.active = previousActive;
        console.warn(response?.error || 'Не удалось сохранить набор');
      }
      this.updateControlsUI();
      return response;
    }).catch(error => {
      if (revision === this.currentRevision(id)) {
        set.active = previousActive;
        this.updateControlsUI();
      }
      console.warn(error?.message || 'Не удалось сохранить набор');
    });
    this._lastMutationPromise = mutation;
    return mutation;
  }

  replaceSet(data) {
    if (!data?.id) return;
    const set = new HeaderSet(data);
    const index = this.sets.findIndex(item => item.id === set.id);
    if (index === -1) {
      this.sets.push(set);
    } else {
      this.sets[index] = set;
    }
    if (this.selectedSetId === set.id) this.currentSet = set;
    this.ui = uiState(this.currentSet);
  }

  nextRevision(id) {
    const revision = (this._setRevisions.get(id) || 0) + 1;
    this._setRevisions.set(id, revision);
    return revision;
  }

  currentRevision(id) {
    return this._setRevisions.get(id) || 0;
  }

  showButtonFeedback(button, message, success) {
    if (!button) return;
    const original = button.dataset.feedbackOriginal || button.innerHTML;
    button.dataset.feedbackOriginal = original;
    clearTimeout(button._feedbackTimer);
    button.innerHTML = `${success ? ICON.copyCheck : ICON.cross}<span>${this.escape(message)}</span>`;
    button._feedbackTimer = setTimeout(() => {
      button.innerHTML = original;
      delete button.dataset.feedbackOriginal;
    }, 1200);
  }

  openPresetsDialog() {
    if (!this.currentSet) return;
    const overlay = document.createElement('div');
    overlay.className = 'hk-overlay';
    const items = HEADER_PRESETS.map(preset => `
      <button class="hk-preset-item" type="button" data-preset-id="${this.escape(preset.id)}">
        <span class="hk-preset-title">${this.escape(t(preset.titleKey))}</span>
        <span class="hk-preset-desc">${this.escape(t(preset.descriptionKey))}</span>
      </button>
    `).join('');
    overlay.innerHTML = `
      <div class="hk-modal hk-presets-modal" role="dialog" aria-modal="true"
        aria-label="${this.escape(t('presetsTitle'))}">
        <h2>${this.escape(t('presetsTitle'))}</h2>
        <p>${this.escape(t('presetsBody'))}</p>
        <div class="hk-preset-list">${items}</div>
        <div class="hk-modal-actions">
          <button class="hk-modal-button" data-action="cancel" type="button">${t('cancel')}</button>
        </div>
      </div>
    `;
    document.body.appendChild(overlay);
    const close = () => overlay.remove();
    overlay.addEventListener('click', event => {
      if (event.target === overlay) return close();
      if (event.target.closest('[data-action="cancel"]')) return close();
      const button = event.target.closest('[data-preset-id]');
      if (!button) return;
      const preset = getHeaderPreset(button.dataset.presetId);
      close();
      if (preset) this.applyPreset(preset);
    });
    overlay.addEventListener('keydown', event => {
      if (event.key === 'Escape') close();
    });
    setTimeout(() => overlay.querySelector('.hk-preset-item')?.focus(), 0);
  }

  applyPreset(preset) {
    if (!preset || !this.currentSet) return;
    const previousActive = this.currentSet.active;
    this.currentSet.headers = mergeHeaderPreset(this.currentSet.headers, preset);
    this.renderHeaders();
    if (!previousActive && hasEffectiveHeaders(this.currentSet.headers)) {
      this.currentSet.active = true;
    }
    this.updateControlsUI();
    this.persistSet(this.currentSet, previousActive);
  }

  confirmDialog({ title, body }) {
    return new Promise(resolve => {
      const overlay = document.createElement('div');
      overlay.className = 'hk-overlay';
      overlay.innerHTML = `
        <div class="hk-modal" role="alertdialog" aria-modal="true">
          <h2>${this.escape(title)}</h2>
          <p>${this.escape(body)}</p>
          <div class="hk-modal-actions">
            <button class="hk-modal-button" data-action="cancel" type="button">${t('cancel')}</button>
            <button class="hk-modal-button is-danger" data-action="confirm" type="button">${t('confirmDelete')}</button>
          </div>
        </div>
      `;
      document.body.appendChild(overlay);
      const finish = value => {
        overlay.remove();
        resolve(value);
      };
      overlay.addEventListener('click', event => {
        if (event.target === overlay) return finish(false);
        const action = event.target.closest('[data-action]')?.dataset.action;
        if (action) finish(action === 'confirm');
      });
      overlay.addEventListener('keydown', event => {
        if (event.key === 'Escape') finish(false);
      });
      setTimeout(() => overlay.querySelector('[data-action="confirm"]')?.focus(), 0);
    });
  }
}
