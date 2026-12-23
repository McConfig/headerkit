import {
  buildRequestCondition,
  createAllRequestsMatch,
  hasConditionConstraints,
  normalizeRequestMatch,
  parseRequestExpression,
  RESOURCE_TYPES
} from './conditions.js';
import { t } from './i18n.js';

function makeId() {
  return `redirect_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`;
}

function cleanNote(value) {
  return String(value ?? '').replace(/[\r\n\u2028\u2029]+/g, ' ');
}

export function normalizeRedirect(data = {}) {
  const rawCondition = data.condition && typeof data.condition === 'object'
    ? data.condition
    : { expression: data.expression || '', enabled: true };
  const condition = String(rawCondition.expression || '').trim()
    || hasConditionConstraints(rawCondition)
    ? normalizeRequestMatch(rawCondition)
    : createAllRequestsMatch(rawCondition);
  return {
    id: data.id || makeId(),
    enabled: data.enabled !== false,
    condition,
    target: String(data.target || '').trim(),
    note: cleanNote(data.note)
  };
}

export function hasRedirectSubstitution(target) {
  return /\$[1-9]|\\[1-9]/.test(String(target || ''));
}

function validHttpUrl(value) {
  try {
    const url = new URL(value);
    return /^https?:$/.test(url.protocol) && !!url.hostname;
  } catch (_) {
    return false;
  }
}

function escapeRegex(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function wildcardCaptureRegex(value) {
  return value.split('*').map(escapeRegex).join('(.*)');
}

function countCaptureGroups(source) {
  let count = 0;
  let escaped = false;
  let inClass = false;
  for (let index = 0; index < source.length; index += 1) {
    const char = source[index];
    if (escaped) { escaped = false; continue; }
    if (char === '\\') { escaped = true; continue; }
    if (char === '[') { inClass = true; continue; }
    if (char === ']' && inClass) { inClass = false; continue; }
    if (inClass || char !== '(') continue;
    const next = source[index + 1];
    if (next === '?') continue;
    count += 1;
  }
  return count;
}

function maxSubstitutionIndex(target) {
  let max = 0;
  for (const match of String(target).matchAll(/[$\\]([1-9])/g)) {
    max = Math.max(max, Number(match[1]));
  }
  return max;
}

function toDnrSubstitution(target) {
  return String(target).replace(/[$\\]([1-9])/g, '\\$1');
}

/**
 * Собирает DNR-условие и действие redirect.
 * Возвращает { condition, action } или { error }.
 */
export function buildRedirectDnr(match, target) {
  const raw = match && typeof match === 'object' ? match : {};
  const safe = String(raw.expression || '').trim() || hasConditionConstraints(raw)
    ? raw
    : createAllRequestsMatch(raw);
  const normalized = normalizeRequestMatch(safe);
  if (!normalized.validation.valid) {
    return { error: normalized.validation.reason || t('filterInvalidHostOrUrl') };
  }
  const condition = buildRequestCondition(normalized, RESOURCE_TYPES);
  if (!condition) {
    return { error: normalized.validation.reason || t('filterInvalidHostOrUrl') };
  }
  const value = String(target || '').trim();
  if (!value) return { error: t('redirectTargetRequired') };

  if (!hasRedirectSubstitution(value)) {
    if (!validHttpUrl(value)) return { error: t('redirectTargetInvalid') };
    return {
      condition,
      action: { type: 'redirect', redirect: { url: value } }
    };
  }

  const expression = String(normalized.expression || '').trim();
  const parsed = parseRequestExpression(expression, normalized.typeOverride || null);
  if (!parsed.valid) {
    return { error: parsed.reason || t('filterInvalidHostOrUrl') };
  }
  let source;
  if (parsed.kind === 'regex') {
    source = parsed.regexSource;
  } else if (parsed.kind === 'urlWildcard') {
    source = `^${wildcardCaptureRegex(expression)}$`;
  } else {
    return { error: t('redirectSubstitutionUnsupported') };
  }
  const captureCount = countCaptureGroups(source);
  const needed = maxSubstitutionIndex(value);
  if (!captureCount) return { error: t('redirectNoCaptureGroups') };
  if (needed > captureCount) {
    return { error: t('redirectMissingGroup', String(needed)) };
  }
  const targetCheck = value.replace(/[$\\][1-9]/g, 'x');
  if (!validHttpUrl(targetCheck)) return { error: t('redirectTargetInvalid') };

  return {
    condition: {
      ...condition,
      regexFilter: source,
      isUrlFilterCaseSensitive: !!parsed.caseSensitive
    },
    action: {
      type: 'redirect',
      redirect: { regexSubstitution: toDnrSubstitution(value) }
    }
  };
}

export function validateRedirect(redirect) {
  const normalized = normalizeRedirect(redirect);
  const built = buildRedirectDnr(normalized.condition, normalized.target);
  if (built.error) return built.error;
  if (normalized.enabled === false) return '';
  return '';
}
