import { t } from './i18n.js';

const ALL_REQUESTS = 'allRequests';

export const RequestFilterLimits = Object.freeze({
  MAX_EXPRESSION_LENGTH: 1024,
  MAX_REGEX_LENGTH: 512,
  MAX_WILDCARDS: 32,
  MAX_REGEX_GROUPS: 32,
  MAX_REGEX_NESTING_DEPTH: 8,
  MAX_FILTERS_PER_PROFILE: 100,
  MAX_TEST_URL_LENGTH: 8192,
  MAX_SET_FILE_BYTES: 128 * 1024,
  MAX_ALL_SETS_FILE_BYTES: 1024 * 1024,
  MAX_SETS_PER_FILE: 200,
  REGEX_TEST_TIMEOUT_MS: 100
});

// Список методов и типов ресурсов совпадает с тем, что поддерживает
// declarativeNetRequest в Chrome/Edge 88+. Явный список типов ресурсов также
// включает main_frame, который Chrome не добавляет по умолчанию, если
// resourceTypes не задан.
export const HTTP_METHODS = Object.freeze([
  'GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD', 'OPTIONS'
]);

export const RESOURCE_TYPES = Object.freeze([
  'main_frame',
  'sub_frame',
  'stylesheet',
  'script',
  'image',
  'font',
  'object',
  'xmlhttprequest',
  'ping',
  'csp_report',
  'media',
  'websocket',
  'other'
]);

export const PARTY_VALUES = Object.freeze(['any', 'first', 'third']);

const DOMAIN_PATTERN = /^(?=.{1,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)*$/i;

function normalizeList(value, transform) {
  const items = Array.isArray(value)
    ? value
    : typeof value === 'string' ? value.split(/[\s,]+/) : [];
  const result = [];
  items.forEach(item => {
    const normalized = transform(String(item ?? '').trim());
    if (normalized && !result.includes(normalized)) result.push(normalized);
  });
  return result;
}

export function normalizeMethods(value) {
  return normalizeList(value, item => {
    const upper = item.toUpperCase();
    return HTTP_METHODS.includes(upper) ? upper : '';
  });
}

export function normalizeResourceTypes(value) {
  return normalizeList(value, item => {
    const lower = item.toLowerCase();
    return RESOURCE_TYPES.includes(lower) ? lower : '';
  });
}

export function normalizeExcludedDomains(value) {
  let items;
  if (Array.isArray(value)) items = value;
  else if (typeof value === 'string') items = value.split(/[,\n]+/);
  else items = [];
  const result = [];
  items.forEach(item => {
    const domain = String(item ?? '')
      .trim()
      .toLowerCase()
      .replace(/^\*\./, '')
      .replace(/^\./, '')
      .replace(/\.$/, '');
    if (domain && !result.includes(domain)) result.push(domain);
  });
  return result;
}

export function isValidExcludedDomain(domain) {
  return DOMAIN_PATTERN.test(String(domain || ''));
}

export function hasConditionConstraints(condition = {}) {
  if (!condition || typeof condition !== 'object') return false;
  return normalizeMethods(condition.methods).length > 0
    || normalizeResourceTypes(condition.resourceTypes).length > 0
    || condition.party === 'first'
    || condition.party === 'third'
    || normalizeExcludedDomains(condition.excludedDomains).length > 0;
}

function makeId(prefix) {
  return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`;
}

function escapeRegex(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function wildcardRegex(value) {
  return value
    .split('*')
    .map(part => escapeRegex(part))
    .join('.*');
}

function parseRegexLiteral(value) {
  if (!value.startsWith('/')) return null;
  const lastSlash = value.lastIndexOf('/');
  if (lastSlash <= 0) return null;
  return {
    source: value.slice(1, lastSlash),
    flags: value.slice(lastSlash + 1)
  };
}

function looksLikeRegex(value) {
  return value.startsWith('^')
    || value.endsWith('$')
    || value.includes('\\')
    || /[()[\]{}|]/.test(value)
    || /(?:\.\+|[a-z0-9)\]][+?])/i.test(value);
}

function regexMetrics(source) {
  let escaped = false;
  let inCharacterClass = false;
  let depth = 0;
  let groups = 0;
  let maxDepth = 0;

  for (const character of source) {
    if (escaped) {
      escaped = false;
      continue;
    }
    if (character === '\\') {
      escaped = true;
      continue;
    }
    if (character === '[') {
      inCharacterClass = true;
      continue;
    }
    if (character === ']' && inCharacterClass) {
      inCharacterClass = false;
      continue;
    }
    if (inCharacterClass) continue;
    if (character === '(') {
      groups += 1;
      depth += 1;
      maxDepth = Math.max(maxDepth, depth);
    } else if (character === ')' && depth > 0) {
      depth -= 1;
    }
  }

  return { groups, maxDepth };
}

function repeatingQuantifierAt(source, index) {
  const character = source[index];
  if (character === '*' || character === '+') return true;
  if (character !== '{') return false;
  const closing = source.indexOf('}', index + 1);
  if (closing === -1) return false;
  const range = source.slice(index + 1, closing);
  const match = range.match(/^(\d+)(?:,(\d*))?$/);
  if (!match) return false;
  if (!range.includes(',')) return Number(match[1]) > 1;
  return match[2] === '' || Number(match[2]) > 1;
}

function lastQuantifier(value) {
  let escaped = false;
  let inCharacterClass = false;
  let result = null;

  for (let index = 0; index < value.length; index += 1) {
    const character = value[index];
    if (escaped) {
      escaped = false;
      continue;
    }
    if (character === '\\') {
      escaped = true;
      continue;
    }
    if (character === '[') {
      inCharacterClass = true;
      continue;
    }
    if (character === ']' && inCharacterClass) {
      inCharacterClass = false;
      continue;
    }
    if (inCharacterClass) continue;
    if (character === '*' || character === '+' || character === '?') {
      result = { start: index, end: index };
    } else if (character === '{' && repeatingQuantifierAt(value, index)) {
      result = {
        start: index,
        end: value.indexOf('}', index + 1)
      };
    }
  }

  return result;
}

function hasRequiredLiteralAfter(value, quantifier) {
  const suffix = value.slice(quantifier.end + 1);
  if (!suffix || suffix.includes('|')) return false;

  let escaped = false;
  for (const character of suffix) {
    if (escaped) return true;
    if (character === '\\') {
      escaped = true;
      continue;
    }
    if (!'()[]{}*+?.^$'.includes(character)) return true;
  }
  return false;
}

function topLevelAlternatives(value) {
  const alternatives = [];
  let current = '';
  let escaped = false;
  let inCharacterClass = false;
  let depth = 0;

  for (const character of value) {
    if (escaped) {
      current += `\\${character}`;
      escaped = false;
      continue;
    }
    if (character === '\\') {
      escaped = true;
      continue;
    }
    if (character === '[') {
      inCharacterClass = true;
      current += character;
      continue;
    }
    if (character === ']' && inCharacterClass) {
      inCharacterClass = false;
      current += character;
      continue;
    }
    if (!inCharacterClass) {
      if (character === '(') depth += 1;
      if (character === ')' && depth > 0) depth -= 1;
      if (character === '|' && depth === 0) {
        alternatives.push(current);
        current = '';
        continue;
      }
    }
    current += character;
  }
  if (escaped) return null;
  alternatives.push(current);
  return alternatives.length > 1 ? alternatives : null;
}

function literalAlternative(value) {
  let result = '';
  let escaped = false;

  for (const character of value) {
    if (escaped) {
      if (/[0-9A-Za-z]/.test(character)) return null;
      result += character;
      escaped = false;
      continue;
    }
    if (character === '\\') {
      escaped = true;
      continue;
    }
    if ('.^$*+?{}[]()'.includes(character)) return null;
    result += character;
  }

  return !escaped && result ? result : null;
}

function canComposeFrom(value, alternatives) {
  const reachable = new Set([0]);
  for (let index = 0; index < value.length; index += 1) {
    if (!reachable.has(index)) continue;
    alternatives.forEach(alternative => {
      if (value.startsWith(alternative, index)) {
        reachable.add(index + alternative.length);
      }
    });
  }
  return reachable.has(value.length);
}

function ambiguousLiteralAlternatives(body) {
  const branches = topLevelAlternatives(body);
  if (!branches) return false;
  const alternatives = branches.map(literalAlternative);
  if (alternatives.some(value => !value)) return false;
  if (new Set(alternatives).size !== alternatives.length) return true;

  return alternatives.some(shorter =>
    alternatives.some(longer => {
      if (shorter === longer || !longer.startsWith(shorter)) return false;
      return canComposeFrom(longer.slice(shorter.length), alternatives);
    })
  );
}

function hasRiskyNestedQuantifier(source) {
  const stack = [];
  let escaped = false;
  let inCharacterClass = false;

  for (let index = 0; index < source.length; index += 1) {
    const character = source[index];
    if (escaped) {
      escaped = false;
      continue;
    }
    if (character === '\\') {
      escaped = true;
      continue;
    }
    if (character === '[') {
      inCharacterClass = true;
      continue;
    }
    if (character === ']' && inCharacterClass) {
      inCharacterClass = false;
      continue;
    }
    if (inCharacterClass) continue;

    if (character === '(') {
      stack.push(index);
      continue;
    }
    if (character !== ')' || !stack.length) continue;

    const start = stack.pop();
    if (!repeatingQuantifierAt(source, index + 1)) continue;
    const body = source.slice(start + 1, index).replace(/^\?:/, '');
    const innerQuantifier = lastQuantifier(body);
    if (innerQuantifier
      && !hasRequiredLiteralAfter(body, innerQuantifier)) {
      return true;
    }
  }

  return false;
}

function hasAmbiguousRepeatedAlternation(source) {
  const stack = [];
  let escaped = false;
  let inCharacterClass = false;

  for (let index = 0; index < source.length; index += 1) {
    const character = source[index];
    if (escaped) {
      escaped = false;
      continue;
    }
    if (character === '\\') {
      escaped = true;
      continue;
    }
    if (character === '[') {
      inCharacterClass = true;
      continue;
    }
    if (character === ']' && inCharacterClass) {
      inCharacterClass = false;
      continue;
    }
    if (inCharacterClass) continue;

    if (character === '(') {
      stack.push(index);
      continue;
    }
    if (character !== ')' || !stack.length) continue;

    const start = stack.pop();
    if (!repeatingQuantifierAt(source, index + 1)) continue;
    const body = source.slice(start + 1, index).replace(/^\?:/, '');
    if (ambiguousLiteralAlternatives(body)) return true;
  }

  return false;
}

function regexSafetyReason(source) {
  if (source.length > RequestFilterLimits.MAX_REGEX_LENGTH) {
    return t('regexTooLong', RequestFilterLimits.MAX_REGEX_LENGTH);
  }
  if (/\\[1-9]/.test(source) || /\\k<[^>]+>/.test(source)) {
    return t('regexBackreferences');
  }
  if (/\(\?(?:[=!]|<[=!])/.test(source)) {
    return t('regexLookaround');
  }

  const metrics = regexMetrics(source);
  if (metrics.groups > RequestFilterLimits.MAX_REGEX_GROUPS) {
    return t('regexTooManyGroups', RequestFilterLimits.MAX_REGEX_GROUPS);
  }
  if (metrics.maxDepth > RequestFilterLimits.MAX_REGEX_NESTING_DEPTH) {
    return t('regexTooDeep', RequestFilterLimits.MAX_REGEX_NESTING_DEPTH);
  }
  if (hasRiskyNestedQuantifier(source)) {
    return t('regexNestedRepeat');
  }
  if (hasAmbiguousRepeatedAlternation(source)) {
    return t('regexAmbiguousAlternative');
  }
  return '';
}

function isCatchAll(value) {
  const hostLike = value.replace(/:\d+$/, '');
  if (!value.includes('/') && hostLike.includes('*') && !hostLike.replace(/[*.]/g, '')) {
    return true;
  }
  if (/^https?:\/\//i.test(value)) {
    const rest = value.replace(/^https?:\/\//i, '');
    return rest.includes('*') && !rest.replace(/[*/.:?#=&]/g, '');
  }
  return false;
}

function plausibleHost(value) {
  if (/^\[[0-9a-f:.]+\](?::\d+)?$/i.test(value)) return true;

  let host = value;
  const portMatch = value.match(/^(.*):(\d+)$/);
  if (portMatch) {
    host = portMatch[1];
    if (Number(portMatch[2]) > 65535) return false;
  } else if (value.includes(':')) {
    return false;
  }

  if (host.endsWith('.')) host = host.slice(0, -1);
  return !!host && host.split('.').every(label =>
    label && /^[a-z0-9_*-]+$/i.test(label)
  );
}

function validAbsoluteUrl(value) {
  try {
    const url = new URL(value);
    return /^https?:$/.test(url.protocol) && plausibleHost(url.host);
  } catch (_) {
    return false;
  }
}

function parsePattern(value) {
  if (/\s/.test(value)) {
    return { valid: false, kind: 'invalid', reason: t('filterSpaces') };
  }
  if (isCatchAll(value)) {
    return { valid: false, kind: 'invalid', reason: t('filterRemoveToApplyAll') };
  }

  const absolute = /^[a-z][a-z0-9+.-]*:\/\//i.test(value);
  const hasPath = value.includes('/');
  const wildcard = value.includes('*');
  const wildcardCount = value.split('*').length - 1;

  if (wildcardCount > RequestFilterLimits.MAX_WILDCARDS) {
    return {
      valid: false,
      kind: 'invalid',
      reason: t('filterTooManyWildcards', RequestFilterLimits.MAX_WILDCARDS)
    };
  }

  if (absolute) {
    if (!validAbsoluteUrl(value.replace(/\*/g, 'x'))) {
      return { valid: false, kind: 'invalid', reason: t('filterInvalidHttpUrl') };
    }
    return { valid: true, kind: wildcard ? 'urlWildcard' : 'exactUrl' };
  }

  if (hasPath || !plausibleHost(value)) {
    return { valid: false, kind: 'invalid', reason: t('filterInvalidHostOrUrl') };
  }

  return { valid: true, kind: wildcard ? 'hostWildcard' : 'exactHost' };
}

export function parseRequestExpression(expression, typeOverride = null) {
  const value = String(expression || '').trim();
  if (!value) {
    return { valid: false, kind: 'empty', reason: '' };
  }
  if (value.length > RequestFilterLimits.MAX_EXPRESSION_LENGTH) {
    return {
      valid: false,
      kind: 'invalid',
      reason: t('filterExpressionTooLong', RequestFilterLimits.MAX_EXPRESSION_LENGTH)
    };
  }

  const literal = parseRegexLiteral(value);
  const forcedRegex = typeOverride === 'regex';
  if (literal || forcedRegex || looksLikeRegex(value)) {
    const source = literal ? literal.source : value;
    const flags = literal ? literal.flags : '';
    if (flags && flags !== 'i') {
      return { valid: false, kind: 'regex', reason: t('regexOnlyIflag') };
    }
    if ([...source].some(character => character.charCodeAt(0) > 127)) {
      return { valid: false, kind: 'regex', reason: t('regexAsciiOnly') };
    }
    const safetyReason = regexSafetyReason(source);
    if (safetyReason) {
      return { valid: false, kind: 'regex', reason: safetyReason };
    }
    try {
      new RegExp(source, flags);
      return {
        valid: true,
        kind: 'regex',
        regexSource: source,
        caseSensitive: !flags.includes('i')
      };
    } catch (_) {
      return { valid: false, kind: 'regex', reason: t('regexInvalid') };
    }
  }

  return parsePattern(value);
}

export function createAllRequestsMatch(data = {}) {
  return {
    id: data.id || makeId('match'),
    expression: '',
    enabled: data.enabled !== false,
    inferredType: ALL_REQUESTS,
    typeOverride: null,
    effectiveType: ALL_REQUESTS,
    methods: [],
    resourceTypes: [],
    party: 'any',
    excludedDomains: [],
    runtimeValidationReason: '',
    validation: { valid: true, reason: '' }
  };
}

export function isAllRequestsMatch(match) {
  return match?.effectiveType === ALL_REQUESTS
    || match?.inferredType === ALL_REQUESTS;
}

export function normalizeRequestMatch(data = {}) {
  if (isAllRequestsMatch(data)) {
    return createAllRequestsMatch(data);
  }

  const expression = String(data.expression ?? data.value ?? '');
  const typeOverride = data.typeOverride || null;
  const methods = normalizeMethods(data.methods);
  const resourceTypes = normalizeResourceTypes(data.resourceTypes);
  const party = data.party === 'first' || data.party === 'third'
    ? data.party
    : 'any';
  const excludedDomains = normalizeExcludedDomains(data.excludedDomains);
  const hasConstraints = methods.length > 0
    || resourceTypes.length > 0
    || party !== 'any'
    || excludedDomains.length > 0;

  const parsed = expression.trim()
    ? parseRequestExpression(expression, typeOverride)
    : hasConstraints
      ? { valid: true, kind: 'constrained', reason: '' }
      : { valid: false, kind: 'empty', reason: '' };
  const runtimeValidationReason = String(data.runtimeValidationReason || '');
  const invalidExcluded = excludedDomains.find(domain =>
    !isValidExcludedDomain(domain)
  ) || '';
  const exclusionReason = invalidExcluded
    ? t('filterInvalidExcludedDomain', invalidExcluded)
    : '';
  const reason = runtimeValidationReason || parsed.reason || exclusionReason;
  return {
    id: data.id || makeId('match'),
    expression,
    enabled: data.enabled !== false,
    inferredType: parsed.kind,
    typeOverride,
    effectiveType: parsed.kind,
    methods,
    resourceTypes,
    party,
    excludedDomains,
    runtimeValidationReason,
    validation: {
      valid: parsed.valid && !invalidExcluded && !runtimeValidationReason,
      reason
    }
  };
}

export function getUserRequestMatches(rule) {
  const matches = rule?.conditions || rule?.requestMatches || [];
  return matches.filter(match => !isAllRequestsMatch(match));
}

export function ensureRequestMatches(matches = []) {
  const normalized = matches.map(normalizeRequestMatch);
  const userMatches = normalized.filter(match => !isAllRequestsMatch(match));
  const activeMatches = userMatches.filter(match =>
    match.enabled !== false
    && (String(match.expression || '').trim() || hasConditionConstraints(match))
    && match.validation?.valid
  );
  if (activeMatches.length) return userMatches;

  const allRequests = normalized.find(isAllRequestsMatch)
    || createAllRequestsMatch();
  return [allRequests, ...userMatches];
}

function regexCondition(source, caseSensitive, resourceTypes) {
  return {
    regexFilter: source,
    isUrlFilterCaseSensitive: !!caseSensitive,
    resourceTypes
  };
}

function applyConditionConstraints(condition, match) {
  if (match.methods?.length) {
    condition.requestMethods = match.methods.map(method => method.toLowerCase());
  }
  if (match.party === 'first' || match.party === 'third') {
    condition.domainType = match.party === 'first' ? 'firstParty' : 'thirdParty';
  }
  if (match.excludedDomains?.length) {
    condition.excludedRequestDomains = [...match.excludedDomains];
  }
  return condition;
}

export function buildRequestCondition(match, resourceTypes = RESOURCE_TYPES) {
  if (isAllRequestsMatch(match)) {
    return { resourceTypes: [...resourceTypes] };
  }
  if (match?.enabled === false) return null;
  const normalized = normalizeRequestMatch(match);
  if (normalized.enabled === false || !normalized.validation.valid) return null;

  const chosenTypes = normalized.resourceTypes.length
    ? [...normalized.resourceTypes]
    : [...resourceTypes];
  const expression = normalized.expression.trim();
  let condition;

  if (!expression) {
    condition = { resourceTypes: chosenTypes };
    return applyConditionConstraints(condition, normalized);
  }

  const parsed = parseRequestExpression(expression, normalized.typeOverride || null);
  if (!parsed.valid) return null;

  if (parsed.kind === 'regex') {
    condition = regexCondition(parsed.regexSource, parsed.caseSensitive, chosenTypes);
  } else if (parsed.kind === 'exactHost') {
    const hasPort = /:\d+$/.test(expression) || /^\[[0-9a-f:.]+\]:\d+$/i.test(expression);
    const host = escapeRegex(expression.replace(/\.$/, ''));
    const port = hasPort ? '' : '(?::[0-9]+)?';
    condition = regexCondition(`^https?://${host}${port}(?:/|$)`, false, chosenTypes);
  } else if (parsed.kind === 'hostWildcard') {
    let source;
    if (expression.startsWith('*.')) {
      const domain = escapeRegex(expression.slice(2).replace(/\.$/, ''));
      source = `^https?://(?:[^./:]+\\.)*${domain}(?::[0-9]+)?(?:/|$)`;
    } else {
      const optionalPort = expression.includes(':') ? '' : '(?::[0-9]+)?';
      source = `^https?://${wildcardRegex(expression)}${optionalPort}(?:/|$)`;
    }
    condition = regexCondition(source, false, chosenTypes);
  } else if (parsed.kind === 'exactUrl') {
    try {
      condition = regexCondition(`^${escapeRegex(new URL(expression).href)}$`, false, chosenTypes);
    } catch (_) {
      return null;
    }
  } else if (parsed.kind === 'urlWildcard') {
    condition = regexCondition(`^${wildcardRegex(expression)}$`, false, chosenTypes);
  } else {
    return null;
  }

  return applyConditionConstraints(condition, normalized);
}

function sameSite(left, right) {
  const a = String(left || '').toLowerCase().replace(/^www\./, '');
  const b = String(right || '').toLowerCase().replace(/^www\./, '');
  if (!a || !b) return false;
  if (a === b) return true;
  if (/^[0-9.]+$/.test(a) || /^[0-9a-f:]+$/i.test(a)
    || /^[0-9.]+$/.test(b) || /^[0-9a-f:]+$/i.test(b)) return false;
  const aParts = a.split('.');
  const bParts = b.split('.');
  if (aParts.length < 2 || bParts.length < 2) return false;
  return aParts.slice(-2).join('.') === bParts.slice(-2).join('.');
}

export function requestMatchMatchesUrl(match, candidateUrl, request = {}) {
  if (match?.enabled === false) return false;
  const normalized = normalizeRequestMatch(match);
  if (normalized.enabled === false) return false;
  if (String(candidateUrl || '').length > RequestFilterLimits.MAX_TEST_URL_LENGTH) {
    return false;
  }
  if (normalized.runtimeValidationReason || !normalized.validation.valid) {
    return false;
  }

  let url;
  try {
    url = new URL(candidateUrl);
    if (!/^https?:$/.test(url.protocol)) return false;
  } catch (_) {
    return false;
  }

  const hostname = url.hostname.toLowerCase();
  if (normalized.excludedDomains.some(domain =>
    hostname === domain || hostname.endsWith(`.${domain}`)
  )) {
    return false;
  }

  const method = String(request?.method || '').trim().toUpperCase();
  if (method && normalized.methods.length
    && !normalized.methods.includes(method)) {
    return false;
  }

  const resourceType = String(
    request?.resourceType || request?.type || ''
  ).trim().toLowerCase();
  if (resourceType && normalized.resourceTypes.length
    && !normalized.resourceTypes.includes(resourceType)) {
    return false;
  }

  if (normalized.party !== 'any' && request?.initiatorUrl) {
    let initiatorHost = '';
    try {
      initiatorHost = new URL(request.initiatorUrl).hostname.toLowerCase();
    } catch (_) {
      initiatorHost = '';
    }
    if (initiatorHost) {
      const firstParty = sameSite(hostname, initiatorHost);
      if ((normalized.party === 'first') !== firstParty) return false;
    }
  }

  const expression = normalized.expression.trim();
  if (!expression) return true;

  const parsed = parseRequestExpression(expression, normalized.typeOverride || null);
  if (!parsed.valid) return false;

  if (parsed.kind === 'exactHost') {
    const target = expression.replace(/\.$/, '').toLowerCase();
    return (target.includes(':') ? url.host : url.hostname).toLowerCase() === target;
  }

  if (parsed.kind === 'hostWildcard') {
    if (expression.startsWith('*.')) {
      const domain = expression.slice(2).toLowerCase();
      return hostname === domain || hostname.endsWith(`.${domain}`);
    }
    const candidate = expression.includes(':') ? url.host : url.hostname;
    return wildcardMatches(expression, candidate);
  }

  if (parsed.kind === 'exactUrl') {
    try {
      return url.href === new URL(expression).href;
    } catch (_) {
      return false;
    }
  }

  if (parsed.kind === 'urlWildcard') {
    return wildcardMatches(expression, url.href);
  }

  if (parsed.kind === 'regex') {
    return new RegExp(parsed.regexSource, parsed.caseSensitive ? '' : 'i').test(url.href);
  }

  return false;
}

function wildcardMatches(pattern, candidate) {
  const normalizedPattern = String(pattern || '').toLowerCase();
  const normalizedCandidate = String(candidate || '').toLowerCase();
  let patternIndex = 0;
  let candidateIndex = 0;
  let starIndex = -1;
  let retryIndex = -1;

  while (candidateIndex < normalizedCandidate.length) {
    if (patternIndex < normalizedPattern.length
      && normalizedPattern[patternIndex] === normalizedCandidate[candidateIndex]) {
      patternIndex += 1;
      candidateIndex += 1;
      continue;
    }
    if (normalizedPattern[patternIndex] === '*') {
      starIndex = patternIndex;
      retryIndex = candidateIndex;
      patternIndex += 1;
      continue;
    }
    if (starIndex !== -1) {
      patternIndex = starIndex + 1;
      retryIndex += 1;
      candidateIndex = retryIndex;
      continue;
    }
    return false;
  }

  while (normalizedPattern[patternIndex] === '*') patternIndex += 1;
  return patternIndex === normalizedPattern.length;
}

export const RequestMatchType = Object.freeze({
  ALL_REQUESTS
});

export function serializedUtf8Size(value) {
  const serialized = typeof value === 'string' ? value : JSON.stringify(value);
  let bytes = 0;
  for (const character of serialized) {
    const codePoint = character.codePointAt(0);
    if (codePoint <= 0x7f) bytes += 1;
    else if (codePoint <= 0x7ff) bytes += 2;
    else if (codePoint <= 0xffff) bytes += 3;
    else bytes += 4;
  }
  return bytes;
}
