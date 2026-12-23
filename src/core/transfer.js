/**
 * Импорт и экспорт наборов в JSON-файлы.
 *
 * Одиночный набор (формат версии 1):
 * {
 *   "format": "headerkit",
 *   "version": 1,
 *   "set": { "name": "...", "active": true, "headers": [...], "conditions": [...] }
 * }
 *
 * Все наборы (формат версии 2):
 * {
 *   "format": "headerkit",
 *   "version": 2,
 *   "exportedAt": "2026-12-23T10:00:00.000Z",
 *   "sets": [{ "name": "...", "active": true, "headers": [...], "conditions": [...] }]
 * }
 *
 * Импорт также принимает набор без обёртки и массив наборов без обёртки.
 */
import { HeaderSet } from './HeaderSet.js';
import {
  createAllRequestsMatch,
  hasConditionConstraints,
  isAllRequestsMatch,
  normalizeExcludedDomains,
  normalizeMethods,
  normalizeRequestMatch,
  normalizeResourceTypes,
  RequestFilterLimits,
  serializedUtf8Size
} from './conditions.js';
import { ValidationUtils } from './validation.js';
import { t } from './i18n.js';

export const TRANSFER_FORMAT = 'headerkit';
export const TRANSFER_VERSION = 1;
export const TRANSFER_ALL_VERSION = 2;

function cleanHeader(header) {
  return {
    name: String(header.name || '').trim(),
    value: String(header.value ?? ''),
    note: String(header.note ?? ''),
    enabled: header.enabled !== false,
    direction: header.direction === 'response' ? 'response' : 'request',
    operation: header.operation || 'set'
  };
}

function isExportableHeader(header) {
  const name = String(header?.name || '').trim();
  return !!name
    && !ValidationUtils.validateHeaderName(name).length
    && !ValidationUtils.validateHeaderValue(header?.value ?? '').length;
}

function cleanCondition(condition) {
  const expression = String(condition.expression ?? '').trim();
  const result = {
    expression,
    enabled: condition.enabled !== false
  };
  const methods = normalizeMethods(condition.methods);
  const resourceTypes = normalizeResourceTypes(condition.resourceTypes);
  const excludedDomains = normalizeExcludedDomains(condition.excludedDomains);
  if (methods.length) result.methods = methods;
  if (resourceTypes.length) result.resourceTypes = resourceTypes;
  if (condition.party === 'first' || condition.party === 'third') {
    result.party = condition.party;
  }
  if (excludedDomains.length) result.excludedDomains = excludedDomains;
  return result;
}

function isExportableCondition(condition) {
  const expression = String(condition?.expression || '').trim();
  if (!expression && !hasConditionConstraints(condition)) return false;
  return normalizeRequestMatch({
    ...condition,
    expression,
    runtimeValidationReason: ''
  }).validation.valid;
}

export function exportFileName(name) {
  const base = String(name || '')
    .trim()
    .replace(/[\\/:*?"<>|]+/g, ' ')
    .replace(/\s+/g, ' ')
    .replace(/^\.+|\.+$/g, '')
    .slice(0, 60);
  return `headerkit-${base || 'набор'}.json`;
}

export function allSetsFileName(date = new Date()) {
  const stamp = date.toISOString().slice(0, 10);
  return `headerkit-all-${stamp}.json`;
}

function serializeSetData(set) {
  const source = new HeaderSet(
    typeof set?.toJSON === 'function' ? set.toJSON() : set
  );
  const headers = source.headers.filter(isExportableHeader).map(cleanHeader);
  const conditions = source.conditions
    .filter(isExportableCondition)
    .map(cleanCondition);
  return {
    name: source.name,
    active: source.active,
    headers,
    conditions
  };
}

export function serializeSet(set) {
  return `${JSON.stringify({
    format: TRANSFER_FORMAT,
    version: TRANSFER_VERSION,
    set: serializeSetData(set)
  }, null, 2)}\n`;
}

export function serializeAllSets(sets, exportedAt = new Date()) {
  const list = Array.isArray(sets) ? sets : [];
  return `${JSON.stringify({
    format: TRANSFER_FORMAT,
    version: TRANSFER_ALL_VERSION,
    exportedAt: exportedAt.toISOString(),
    sets: list.map(serializeSetData)
  }, null, 2)}\n`;
}

function stripMeta(value) {
  if (Array.isArray(value)) return value.map(stripMeta);
  if (!value || typeof value !== 'object') return value;
  const result = {};
  for (const [key, child] of Object.entries(value)) {
    if (['id', 'createdAt', 'updatedAt', 'schemaVersion'].includes(key)) continue;
    result[key] = stripMeta(child);
  }
  return result;
}

function parseSetData(raw, { requireHeaders = true, forceActive = false } = {}) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    throw new Error(t('importUnsupportedFormat'));
  }

  const input = stripMeta(raw);
  input.name = String(raw.name ?? '').trim() || 'Без названия';
  const set = new HeaderSet(input);
  if (forceActive) set.active = true;

  let headerCount = 0;
  let conditionCount = 0;
  for (const rule of set.rules) {
    const headers = [];
    rule.headers.forEach((header, index) => {
      const name = String(header.name || '').trim();
      const value = String(header.value ?? '');
      const note = String(header.note || '').trim();
      if (!name && !value && !note) return;
      if (!name) {
        throw new Error(t('importInvalidHeader', [`#${index + 1}`, t('headerNameRequired')]));
      }
      const nameErrors = ValidationUtils.validateHeaderName(name);
      if (nameErrors.length) {
        throw new Error(t('importInvalidHeader', [name, nameErrors.join(', ')]));
      }
      const valueErrors = ValidationUtils.validateHeaderValue(value);
      if (valueErrors.length) {
        throw new Error(t('importInvalidHeader', [name, valueErrors.join(', ')]));
      }
      headerCount += 1;
      headers.push({ ...header, name, value });
    });
    rule.headers = headers;

    const conditions = [];
    for (const condition of rule.conditions.filter(item => !isAllRequestsMatch(item))) {
      const expression = String(condition.expression || '').trim();
      if (!expression && !hasConditionConstraints(condition)) continue;
      const normalized = normalizeRequestMatch({
        ...condition,
        expression,
        runtimeValidationReason: ''
      });
      if (isAllRequestsMatch(normalized)) continue;
      if (!normalized.validation.valid) {
        throw new Error(t('importInvalidCondition', [
          expression || t('allRequests'),
          normalized.validation.reason || t('filterInvalidHostOrUrl')
        ]));
      }
      conditionCount += 1;
      if (conditionCount > RequestFilterLimits.MAX_FILTERS_PER_PROFILE) {
        throw new Error(t('setConditionLimit', RequestFilterLimits.MAX_FILTERS_PER_PROFILE));
      }
      conditions.push(normalized);
    }
    rule.conditions = conditions.length ? conditions : [createAllRequestsMatch()];
  }

  if (requireHeaders && !headerCount) throw new Error(t('importNoHeaders'));
  return set;
}

export function parseTransferFile(text) {
  const content = String(text ?? '');
  if (serializedUtf8Size(content) > RequestFilterLimits.MAX_ALL_SETS_FILE_BYTES) {
    throw new Error(t('importFileTooLarge', RequestFilterLimits.MAX_ALL_SETS_FILE_BYTES / 1024));
  }
  let data;
  try {
    data = JSON.parse(content);
  } catch (_) {
    throw new Error(t('importInvalidJson'));
  }
  if (!data || typeof data !== 'object' || Array.isArray(data)) {
    throw new Error(t('importInvalidJson'));
  }

  let kind = 'set';
  let rawSet = null;
  let rawSets = null;
  if (Object.prototype.hasOwnProperty.call(data, 'format')) {
    if (data.format !== TRANSFER_FORMAT) {
      throw new Error(t('importUnsupportedFormat'));
    }
    if (data.version === TRANSFER_VERSION) {
      rawSet = data.set;
      if (!rawSet || typeof rawSet !== 'object' || Array.isArray(rawSet)) {
        throw new Error(t('importUnsupportedFormat'));
      }
    } else if (data.version === TRANSFER_ALL_VERSION) {
      if (!Array.isArray(data.sets)) throw new Error(t('importUnsupportedFormat'));
      kind = 'sets';
      rawSets = data.sets;
    } else {
      throw new Error(t('importUnsupportedFormat'));
    }
  } else if (data.v !== undefined) {
    throw new Error(t('importUnsupportedFormat'));
  } else if (Array.isArray(data.sets)
    && !Object.prototype.hasOwnProperty.call(data, 'headers')
    && !Object.prototype.hasOwnProperty.call(data, 'rules')
    && !Object.prototype.hasOwnProperty.call(data, 'conditions')) {
    kind = 'sets';
    rawSets = data.sets;
  } else {
    rawSet = data;
  }

  if (kind === 'set') {
    if (serializedUtf8Size(content) > RequestFilterLimits.MAX_SET_FILE_BYTES) {
      throw new Error(t('importFileTooLarge', RequestFilterLimits.MAX_SET_FILE_BYTES / 1024));
    }
    return { kind, set: parseSetData(rawSet, { requireHeaders: true, forceActive: true }) };
  }

  if (!rawSets.length) throw new Error(t('importNoSets'));
  if (rawSets.length > RequestFilterLimits.MAX_SETS_PER_FILE) {
    throw new Error(t('importTooManySets', RequestFilterLimits.MAX_SETS_PER_FILE));
  }
  const sets = rawSets.map(raw => {
    if (serializedUtf8Size(raw) > RequestFilterLimits.MAX_SET_FILE_BYTES) {
      throw new Error(t('importFileTooLarge', RequestFilterLimits.MAX_SET_FILE_BYTES / 1024));
    }
    return parseSetData(raw, { requireHeaders: false, forceActive: false });
  });
  return { kind: 'sets', sets };
}

export function parseSetFile(text) {
  const parsed = parseTransferFile(text);
  if (parsed.kind !== 'set') throw new Error(t('importUnsupportedFormat'));
  return parsed.set;
}
