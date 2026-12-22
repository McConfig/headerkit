/**
 * Импорт и экспорт набора в JSON-файл.
 *
 * Формат файла:
 * {
 *   "format": "headerkit",
 *   "version": 1,
 *   "set": { "name": "...", "active": true, "headers": [...], "conditions": [...] }
 * }
 */
import { HeaderSet } from './HeaderSet.js';
import {
  createAllRequestsMatch,
  isAllRequestsMatch,
  normalizeRequestMatch,
  RequestFilterLimits,
  serializedUtf8Size
} from './conditions.js';
import { ValidationUtils } from './validation.js';
import { t } from './i18n.js';

export const TRANSFER_FORMAT = 'headerkit';
export const TRANSFER_VERSION = 1;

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

function isExportableCondition(condition) {
  const expression = String(condition?.expression || '').trim();
  if (!expression) return false;
  return normalizeRequestMatch({ ...condition, expression }).validation.valid;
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

export function serializeSet(set) {
  const source = new HeaderSet(
    typeof set?.toJSON === 'function' ? set.toJSON() : set
  );
  const headers = source.headers.filter(isExportableHeader).map(cleanHeader);
  const conditions = source.conditions
    .filter(isExportableCondition)
    .map(condition => ({
      expression: String(condition.expression).trim(),
      enabled: condition.enabled !== false
    }));
  return `${JSON.stringify({
    format: TRANSFER_FORMAT,
    version: TRANSFER_VERSION,
    set: {
      name: source.name,
      active: source.active,
      headers,
      conditions
    }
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

export function parseSetFile(text) {
  const content = String(text ?? '');
  if (serializedUtf8Size(content) > RequestFilterLimits.MAX_SET_FILE_BYTES) {
    throw new Error(t('importFileTooLarge', RequestFilterLimits.MAX_SET_FILE_BYTES / 1024));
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

  let raw = data;
  if (Object.prototype.hasOwnProperty.call(data, 'format')) {
    if (data.format !== TRANSFER_FORMAT || data.version !== TRANSFER_VERSION) {
      throw new Error(t('importUnsupportedFormat'));
    }
    raw = data.set;
  } else if (data.v !== undefined) {
    throw new Error(t('importUnsupportedFormat'));
  }
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    throw new Error(t('importUnsupportedFormat'));
  }

  const input = stripMeta(raw);
  input.name = String(raw.name ?? '').trim() || 'Без названия';
  const set = new HeaderSet(input);
  set.active = true;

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
      if (!expression) continue;
      const normalized = normalizeRequestMatch({
        ...condition,
        expression,
        runtimeValidationReason: ''
      });
      if (!normalized.validation.valid) {
        throw new Error(t('importInvalidCondition', [
          expression,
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

  if (!headerCount) throw new Error(t('importNoHeaders'));
  return set;
}
