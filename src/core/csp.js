import {
  createAllRequestsMatch,
  hasConditionConstraints,
  normalizeRequestMatch
} from './conditions.js';
import { t } from './i18n.js';

export const CSP_MODES = Object.freeze(['enforce', 'reportOnly']);

export const CSP_DIRECTIVES = Object.freeze([
  'default-src',
  'script-src',
  'style-src',
  'img-src',
  'font-src',
  'connect-src',
  'media-src',
  'object-src',
  'frame-src',
  'worker-src',
  'manifest-src',
  'base-uri',
  'form-action',
  'frame-ancestors'
]);

const DIRECTIVE_NAME = /^[a-z][a-z0-9-]*$/i;

function makeId() {
  return `csp_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`;
}

function cleanNote(value) {
  return String(value ?? '').replace(/[\r\n\u2028\u2029]+/g, ' ');
}

export function normalizeCsp(data = {}) {
  const source = data.directives && typeof data.directives === 'object'
    && !Array.isArray(data.directives) ? data.directives : {};
  const directives = {};
  CSP_DIRECTIVES.forEach(name => {
    const value = String(source[name] ?? '').trim();
    if (value) directives[name] = value;
  });
  // Сохраняем и неизвестные директивы, если они пришли из импорта.
  Object.entries(source).forEach(([name, value]) => {
    const clean = String(value ?? '').trim();
    if (clean && !Object.prototype.hasOwnProperty.call(directives, name)) {
      directives[name] = clean;
    }
  });
  const rawCondition = data.condition && typeof data.condition === 'object'
    ? data.condition
    : {};
  const condition = String(rawCondition.expression || '').trim()
    || hasConditionConstraints(rawCondition)
    ? normalizeRequestMatch(rawCondition)
    : createAllRequestsMatch(rawCondition);
  return {
    id: data.id || makeId(),
    enabled: data.enabled !== false,
    mode: data.mode === 'reportOnly' ? 'reportOnly' : 'enforce',
    directives,
    extra: String(data.extra || '').trim(),
    condition,
    note: cleanNote(data.note)
  };
}

export function cspHeaderName(csp) {
  return normalizeCsp(csp).mode === 'reportOnly'
    ? 'Content-Security-Policy-Report-Only'
    : 'Content-Security-Policy';
}

export function buildCspValue(data) {
  const csp = normalizeCsp(data);
  const parts = [];
  CSP_DIRECTIVES.forEach(name => {
    const value = csp.directives[name];
    if (value) parts.push(`${name} ${value}`);
  });
  Object.entries(csp.directives).forEach(([name, value]) => {
    if (!CSP_DIRECTIVES.includes(name) && value) parts.push(`${name} ${value}`);
  });
  const extra = csp.extra.replace(/;\s*$/, '').trim();
  if (extra) parts.push(extra);
  return parts.join('; ');
}

export function validateCsp(data) {
  const csp = normalizeCsp(data);
  const checkControl = value => {
    // eslint-disable-next-line no-control-regex -- reject control characters
    if (/[\x00-\x1F\x7F]/.test(value)) return t('cspControlChars');
    return '';
  };
  const checkValue = value => {
    const controlError = checkControl(value);
    if (controlError) return controlError;
    if (value.includes(';')) return t('cspSemicolon');
    return '';
  };
  for (const [name, value] of Object.entries(csp.directives)) {
    if (!DIRECTIVE_NAME.test(name)) return t('cspDirectiveInvalid', name);
    const error = checkValue(value);
    if (error) return error;
  }
  const extraError = checkControl(csp.extra);
  if (extraError) return extraError;
  if (csp.condition?.validation && !csp.condition.validation.valid) {
    return csp.condition.validation.reason || t('filterInvalidHostOrUrl');
  }
  if (!buildCspValue(csp)) return t('cspEmpty');
  return '';
}

export function cspToHeaderAction(data) {
  const csp = normalizeCsp(data);
  if (!csp.enabled) return null;
  if (validateCsp(csp)) return null;
  return {
    direction: 'response',
    operation: 'set',
    name: cspHeaderName(csp),
    value: buildCspValue(csp),
    condition: csp.condition
  };
}
