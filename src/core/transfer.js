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
import { normalizeHeaderOperation, headerOperationError } from './operations.js';
import { normalizeCookie, validateCookie } from './cookies.js';
import { normalizeCsp, validateCsp } from './csp.js';
import { normalizeRedirect, validateRedirect } from './redirects.js';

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
    operation: normalizeHeaderOperation(header.operation)
  };
}

function isExportableHeader(header) {
  const name = String(header?.name || '').trim();
  const direction = header.direction === 'response' ? 'response' : 'request';
  const operation = normalizeHeaderOperation(header.operation);
  return !!name
    && !ValidationUtils.validateHeaderName(name).length
    && !headerOperationError(direction, operation, name)
    && (operation === 'remove'
      || !ValidationUtils.validateHeaderValue(header?.value ?? '').length);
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

function cleanRedirect(redirect) {
  return {
    target: String(redirect.target || '').trim(),
    note: String(redirect.note ?? ''),
    enabled: redirect.enabled !== false,
    condition: cleanCondition(redirect.condition)
  };
}

function cleanCookie(cookie) {
  return {
    enabled: cookie.enabled !== false,
    direction: cookie.direction,
    operation: cookie.operation,
    name: cookie.name,
    value: cookie.value,
    domain: cookie.domain,
    path: cookie.path,
    expires: cookie.expires,
    maxAge: cookie.maxAge,
    sameSite: cookie.sameSite,
    secure: cookie.secure,
    httpOnly: cookie.httpOnly,
    partitioned: cookie.partitioned,
    note: cookie.note,
    condition: cleanCondition(cookie.condition)
  };
}

function cleanCsp(rule) {
  return {
    enabled: rule.enabled !== false,
    mode: rule.mode,
    directives: { ...rule.directives },
    extra: rule.extra,
    note: rule.note,
    condition: cleanCondition(rule.condition)
  };
}

function serializeSetData(set) {
  const source = new HeaderSet(
    typeof set?.toJSON === 'function' ? set.toJSON() : set
  );
  const headers = source.headers.filter(isExportableHeader).map(cleanHeader);
  const conditions = source.conditions
    .filter(isExportableCondition)
    .map(cleanCondition);
  const data = {
    name: source.name,
    active: source.active,
    headers,
    conditions
  };
  const redirects = (source.redirects || [])
    .filter(redirect => !validateRedirect(redirect))
    .map(cleanRedirect);
  const cookies = (source.cookies || [])
    .filter(cookie => !validateCookie(cookie))
    .map(cleanCookie);
  const csp = (source.csp || [])
    .filter(rule => !validateCsp(rule))
    .map(cleanCsp);
  if (redirects.length) data.redirects = redirects;
  if (cookies.length) data.cookies = cookies;
  if (csp.length) data.csp = csp;
  return data;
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
  const validateItemCondition = condition => {
    const expression = String(condition?.expression || '').trim();
    if (isAllRequestsMatch(condition)
      || (!expression && !hasConditionConstraints(condition))) {
      return createAllRequestsMatch(condition || {});
    }
    const normalized = normalizeRequestMatch({
      ...condition,
      expression,
      runtimeValidationReason: ''
    });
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
    return normalized;
  };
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
      const direction = header.direction === 'response' ? 'response' : 'request';
      const operation = normalizeHeaderOperation(header.operation);
      const operationError = headerOperationError(direction, operation, name);
      if (operationError) {
        throw new Error(t('importInvalidHeader', [name, operationError]));
      }
      if (operation !== 'remove') {
        const valueErrors = ValidationUtils.validateHeaderValue(value);
        if (valueErrors.length) {
          throw new Error(t('importInvalidHeader', [name, valueErrors.join(', ')]));
        }
      }
      headerCount += 1;
      headers.push({ ...header, name, value, direction, operation });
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

  const redirects = [];
  for (const raw of (Array.isArray(set.redirects) ? set.redirects : [])) {
    const redirect = normalizeRedirect(raw);
    if (!redirect.target && !String(redirect.condition?.expression || '').trim()
      && !hasConditionConstraints(redirect.condition)) continue;
    redirect.condition = validateItemCondition(redirect.condition);
    const error = validateRedirect(redirect);
    if (error) throw new Error(t('importInvalidRedirect', error));
    redirects.push(redirect);
  }
  set.redirects = redirects;

  const cookies = [];
  for (const raw of (Array.isArray(set.cookies) ? set.cookies : [])) {
    const cookie = normalizeCookie(raw);
    if (cookie.operation !== 'remove' && !cookie.name && !cookie.value) continue;
    cookie.condition = validateItemCondition(cookie.condition);
    const error = validateCookie(cookie);
    if (error) throw new Error(t('importInvalidCookie', error));
    cookies.push(cookie);
  }
  set.cookies = cookies;

  const csp = [];
  for (const raw of (Array.isArray(set.csp) ? set.csp : [])) {
    const rule = normalizeCsp(raw);
    const hasDirectives = Object.keys(rule.directives).length > 0
      || !!rule.extra;
    if (!hasDirectives) continue;
    rule.condition = validateItemCondition(rule.condition);
    const error = validateCsp(rule);
    if (error) throw new Error(t('importInvalidCsp', error));
    csp.push(rule);
  }
  set.csp = csp;

  const contentCount = headerCount + redirects.length + cookies.length + csp.length;
  if (requireHeaders && !contentCount) throw new Error(t('importNoHeaders'));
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
