import {
  createAllRequestsMatch,
  hasConditionConstraints,
  normalizeRequestMatch
} from './conditions.js';
import { normalizeHeaderOperation } from './operations.js';
import { t } from './i18n.js';

export const COOKIE_SAME_SITE = Object.freeze(['', 'Lax', 'Strict', 'None']);
const COOKIE_NAME = /^[!#$%&'*+\-.^_`|~0-9A-Za-z]+$/;
const DOMAIN = /^(?=.{1,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)*$/i;

function makeId() {
  return `cookie_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`;
}

function cleanNote(value) {
  return String(value ?? '').replace(/[\r\n\u2028\u2029]+/g, ' ');
}

export function normalizeCookie(data = {}) {
  const direction = data.direction === 'response' ? 'response' : 'request';
  const sameSiteRaw = String(data.sameSite || '');
  const sameSite = COOKIE_SAME_SITE.find(item =>
    item.toLowerCase() === sameSiteRaw.toLowerCase()
  ) || '';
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
    direction,
    operation: normalizeHeaderOperation(data.operation),
    name: String(data.name || '').trim(),
    value: String(data.value ?? ''),
    domain: String(data.domain || '').trim().replace(/^\./, ''),
    path: String(data.path || '').trim(),
    expires: String(data.expires || '').trim(),
    maxAge: String(data.maxAge ?? '').trim(),
    sameSite,
    secure: data.secure === true,
    httpOnly: data.httpOnly === true,
    partitioned: data.partitioned === true,
    condition,
    note: cleanNote(data.note)
  };
}

export function validateCookie(cookie) {
  const normalized = normalizeCookie(cookie);
  if (normalized.operation === 'remove') {
    if (normalized.condition?.validation && !normalized.condition.validation.valid) {
      return normalized.condition.validation.reason || t('filterInvalidHostOrUrl');
    }
    return '';
  }
  if (!normalized.name) return t('cookieNameRequired');
  if (!COOKIE_NAME.test(normalized.name)) return t('cookieNameInvalid');
  // eslint-disable-next-line no-control-regex -- reject control characters
  if (/[\x00-\x1F\x7F;]/.test(normalized.value)) return t('cookieValueInvalid');
  if (normalized.domain && !DOMAIN.test(normalized.domain)) {
    return t('cookieDomainInvalid');
  }
  if (normalized.path && !normalized.path.startsWith('/')) {
    return t('cookiePathInvalid');
  }
  if (normalized.expires && Number.isNaN(Date.parse(normalized.expires))) {
    return t('cookieExpiresInvalid');
  }
  if (normalized.maxAge && !/^-?\d+$/.test(normalized.maxAge)) {
    return t('cookieMaxAgeInvalid');
  }
  if (normalized.partitioned && !normalized.secure) return t('cookiePartitionedSecure');
  if (normalized.condition?.validation && !normalized.condition.validation.valid) {
    return normalized.condition.validation.reason || t('filterInvalidHostOrUrl');
  }
  return '';
}

export function cookieToHeaderAction(data) {
  const cookie = normalizeCookie(data);
  if (!cookie.enabled) return null;
  if (cookie.operation === 'remove') {
    return {
      direction: cookie.direction,
      operation: 'remove',
      name: cookie.direction === 'response' ? 'Set-Cookie' : 'Cookie',
      value: '',
      condition: cookie.condition
    };
  }
  if (validateCookie(cookie)) return null;
  const pair = `${cookie.name}=${cookie.value}`;
  if (cookie.direction === 'request') {
    return {
      direction: 'request',
      operation: cookie.operation,
      name: 'Cookie',
      value: pair,
      condition: cookie.condition
    };
  }
  const parts = [pair];
  if (cookie.domain) parts.push(`Domain=${cookie.domain}`);
  if (cookie.path) parts.push(`Path=${cookie.path}`);
  if (cookie.expires) {
    parts.push(`Expires=${new Date(cookie.expires).toUTCString()}`);
  }
  if (cookie.maxAge) parts.push(`Max-Age=${cookie.maxAge}`);
  if (cookie.sameSite) parts.push(`SameSite=${cookie.sameSite}`);
  if (cookie.secure) parts.push('Secure');
  if (cookie.httpOnly) parts.push('HttpOnly');
  if (cookie.partitioned) parts.push('Partitioned');
  return {
    direction: 'response',
    operation: cookie.operation,
    name: 'Set-Cookie',
    value: parts.join('; '),
    condition: cookie.condition
  };
}
