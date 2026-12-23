/**
 * Общие помощники попапа: константы, проверки состояния и поиск
 * переопределений. Вынесены из App.js, чтобы компоненты и контроллер
 * пользовались одним кодом.
 */
import {
  hasConditionConstraints,
  normalizeRequestMatch,
  requestMatchMatchesUrl
} from '../../core/conditions.js';
import { ValidationUtils } from '../../core/validation.js';

export const FEEDBACK_URL = 'https://github.com/McConfig/headerkit/issues';

export const ICON = {
  grip: '<svg viewBox="0 0 16 20" fill="currentColor" aria-hidden="true"><circle cx="5" cy="4" r="1.3"/><circle cx="11" cy="4" r="1.3"/><circle cx="5" cy="10" r="1.3"/><circle cx="11" cy="10" r="1.3"/><circle cx="5" cy="16" r="1.3"/><circle cx="11" cy="16" r="1.3"/></svg>',
  pause: '<svg viewBox="0 0 24 24" class="hk-icon" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"><rect x="6" y="5" width="4" height="14" rx="1"/><rect x="14" y="5" width="4" height="14" rx="1"/></svg>',
  play: '<svg viewBox="0 0 24 24" class="hk-icon" fill="currentColor"><path d="M8 5v14l11-7z"/></svg>',
  x: '<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M6 6l12 12M18 6L6 18"/></svg>',
  pencil: '<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 20h4l10-10-4-4L4 16v4z"/><path d="M13.5 6.5l4 4"/></svg>',
  copy: '<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"><rect x="9" y="9" width="11" height="11" rx="2"/><path d="M5 15V5a2 2 0 012-2h10"/></svg>',
  trash: '<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13"/></svg>',
  reorder: '<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M8 4v16m-3-3 3 3 3-3M16 20V4m-3 3 3-3 3 3"/></svg>',
  check: '<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><path d="M4 12.5l5 5L20 6.5"/></svg>',
  copyCheck: '<svg viewBox="0 0 24 24" class="hk-icon" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M20 6L9 17l-5-5"/></svg>',
  cross: '<svg viewBox="0 0 24 24" class="hk-icon" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><circle cx="12" cy="12" r="9"/><path d="M9 9l6 6M15 9l-6 6"/></svg>',
  dash: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round"><path d="M6 12h12"/></svg>',
  expand: '<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M6 9l6 6 6-6"/></svg>',
  sun: '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="4.2"/><path d="M12 2.5v2.2M12 19.3v2.2M4.2 4.2l1.6 1.6M18.2 18.2l1.6 1.6M2.5 12h2.2M19.3 12h2.2M4.2 19.8l1.6-1.6M18.2 5.8l1.6-1.6"/></svg>',
  moon: '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 14.5A8.5 8.5 0 019.5 4a7 7 0 1010.5 10.5z"/></svg>'
};

export function hasEffectiveHeaders(headers = []) {
  return headers.some(header =>
    header?.enabled !== false
    && !ValidationUtils.validateHeaderName(header?.name).length
    && !ValidationUtils.validateHeaderValue(header?.value).length
  );
}

export function hasEffectiveExtras(set) {
  const redirects = set?.redirects || [];
  const cookies = set?.cookies || [];
  const csp = set?.csp || [];
  return redirects.some(item => item?.enabled !== false && String(item?.target || '').trim())
    || cookies.some(item => item?.enabled !== false
      && (String(item?.name || '').trim() || item?.operation === 'remove'))
    || csp.some(item => item?.enabled !== false
      && (Object.values(item?.directives || {}).some(value => String(value || '').trim())
        || String(item?.extra || '').trim()));
}

export function uiState(set) {
  const effective = hasEffectiveHeaders(set?.headers || [])
    || hasEffectiveExtras(set);
  const enabled = typeof set?.active === 'boolean' ? set.active : !!set?.enabled;
  return {
    hasEffectiveHeaders: effective,
    actionsVisible: effective,
    enabled,
    paused: effective && !enabled
  };
}

export function activeConditions(conditions = []) {
  return conditions
    .map(normalizeRequestMatch)
    .filter(condition =>
      condition.enabled !== false
      && (String(condition.expression || '').trim()
        || hasConditionConstraints(condition))
      && condition.validation.valid
    );
}

export function validHeaderCount(set) {
  return (set?.headers || []).filter(header =>
    !ValidationUtils.validateHeaderName(header?.name).length
    && !ValidationUtils.validateHeaderValue(header?.value).length
  ).length;
}

export function selectorValue(value) {
  return String(value || '').replace(/["\\]/g, '\\$&');
}

function requestScope(set) {
  const conditions = activeConditions(set?.conditions || []);
  return conditions.length
    ? { all: false, conditions }
    : { all: true, conditions: [] };
}

function representativeUrl(condition) {
  const normalized = normalizeRequestMatch(condition);
  const expression = String(normalized.expression || '').trim();
  switch (normalized.effectiveType) {
  case 'exactHost':
    return `https://${expression.replace(/\.$/, '')}/`;
  case 'hostWildcard':
    return `https://${expression.replace(/\*/g, 'overlap').replace(/\.$/, '')}/`;
  case 'exactUrl':
    return expression;
  case 'urlWildcard':
    return expression.replace(/\*/g, 'overlap');
  default:
    return null;
  }
}

function conditionsOverlap(left, right) {
  const leftMatch = normalizeRequestMatch(left);
  const rightMatch = normalizeRequestMatch(right);
  if (leftMatch.effectiveType === rightMatch.effectiveType
    && String(leftMatch.expression).trim() === String(rightMatch.expression).trim()) {
    return true;
  }
  // Подсказка о конфликте не должна запускать пользовательскую регулярку
  // в главном потоке попапа.
  if (leftMatch.effectiveType === 'regex' || rightMatch.effectiveType === 'regex') {
    return false;
  }
  return [representativeUrl(leftMatch), representativeUrl(rightMatch)]
    .filter(Boolean)
    .some(url =>
      requestMatchMatchesUrl(leftMatch, url)
      && requestMatchMatchesUrl(rightMatch, url)
    );
}

export function scopesOverlap(left, right) {
  const leftScope = requestScope(left);
  const rightScope = requestScope(right);
  if (leftScope.all || rightScope.all) {
    return (leftScope.all || leftScope.conditions.length > 0)
      && (rightScope.all || rightScope.conditions.length > 0);
  }
  return leftScope.conditions.some(leftCondition =>
    rightScope.conditions.some(rightCondition =>
      conditionsOverlap(leftCondition, rightCondition)
    )
  );
}

export function findOverridingSet(sets, setId, header) {
  const currentIndex = sets.findIndex(set => set.id === setId);
  if (currentIndex < 0
    || sets[currentIndex].active !== true
    || header?.enabled === false
    || !String(header?.name || '').trim()) return null;

  const name = String(header.name).trim().toLowerCase();
  const direction = header.direction === 'response' ? 'response' : 'request';
  for (let index = sets.length - 1; index > currentIndex; index -= 1) {
    const candidate = sets[index];
    if (candidate.active !== true || !scopesOverlap(sets[currentIndex], candidate)) {
      continue;
    }
    const conflicts = candidate.headers.some(candidateHeader =>
      candidateHeader.enabled !== false
      && String(candidateHeader.name || '').trim().toLowerCase() === name
      && (candidateHeader.direction === 'response' ? 'response' : 'request') === direction
      && String(candidateHeader.value ?? '') !== String(header.value ?? '')
    );
    if (conflicts) return candidate;
  }
  return null;
}

export { findOverridingSet as findOverridingProfile };
