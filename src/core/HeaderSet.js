import {
  createAllRequestsMatch,
  ensureRequestMatches,
  getUserRequestMatches,
  normalizeRequestMatch
} from './conditions.js';
import { normalizeHeaderOperation } from './operations.js';
import { normalizeRedirect } from './redirects.js';
import { normalizeCookie } from './cookies.js';
import { normalizeCsp } from './csp.js';

export const SET_SCHEMA_VERSION = 3;

function makeId(prefix) {
  return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`;
}

// Заметка живёт в одном поле note. Старое имя comment принимаем при чтении
// старых данных, чтобы миграция не теряла текст.
function normalizeHeader(data = {}) {
  const direction = data.direction === 'response'
    || data.type === 'response'
    || data.type === 'responseHeader'
    ? 'response'
    : 'request';
  return {
    id: data.id || makeId('header'),
    direction,
    operation: normalizeHeaderOperation(data.operation),
    name: String(data.name || ''),
    value: String(data.value ?? ''),
    note: String(data.note ?? data.comment ?? '').replace(/[\r\n\u2028\u2029]+/g, ' '),
    enabled: data.enabled !== false
  };
}

function legacyScopeMatches(scope) {
  if (!scope || scope.type === 'all') {
    return [createAllRequestsMatch()];
  }
  if (scope.type === 'domain' && scope.value) {
    return [normalizeRequestMatch({
      expression: `*.${String(scope.value).replace(/^\*\./, '')}`,
      enabled: true
    })];
  }
  if ((scope.type === 'url_prefix' || scope.type === 'prefix') && scope.value) {
    const value = String(scope.value);
    return [normalizeRequestMatch({
      expression: value.endsWith('*') ? value : `${value}*`,
      enabled: true
    })];
  }
  return [createAllRequestsMatch()];
}

function normalizeRule(rule = {}, fallback = {}) {
  const rawHeaders = Array.isArray(rule.headers)
    ? rule.headers
    : Array.isArray(rule.actions) ? rule.actions : (fallback.headers || []);

  let rawConditions;
  if (Array.isArray(rule.conditions)) {
    rawConditions = rule.conditions;
  } else if (Array.isArray(rule.requestMatches)) {
    rawConditions = rule.requestMatches;
  } else if (Array.isArray(fallback.conditions) && fallback.conditions.length) {
    rawConditions = fallback.conditions;
  } else if (Array.isArray(fallback.filters) && fallback.filters.length) {
    rawConditions = fallback.filters;
  } else {
    rawConditions = legacyScopeMatches(fallback.scope);
  }

  return {
    id: rule.id || makeId('rule'),
    name: String(rule.name || ''),
    enabled: rule.enabled !== false,
    conditions: ensureRequestMatches(rawConditions),
    headers: rawHeaders.map(normalizeHeader)
  };
}

/**
 * Набор заголовков.
 *
 * В интерфейсе это набор: имя, список заголовков и условия, при которых они
 * применяются. Внутри хранится расширяемая структура Set -> Rule ->
 * Condition -> Header, чтобы позже можно было добавить несколько правил.
 */
export class HeaderSet {
  constructor(data = {}) {
    this.schemaVersion = SET_SCHEMA_VERSION;
    this.id = data.id || makeId('set');
    this.name = String(data.name || 'Без названия');
    this.active = typeof data.active === 'boolean' ? data.active : !!data.enabled;
    this.pageMatches = Array.isArray(data.pageMatches)
      ? data.pageMatches.map(normalizeRequestMatch)
      : [];
    this.rules = Array.isArray(data.rules) && data.rules.length
      ? data.rules.map(rule => normalizeRule(rule))
      : [normalizeRule({}, data)];
    this.redirects = Array.isArray(data.redirects)
      ? data.redirects.map(normalizeRedirect)
      : [];
    this.cookies = Array.isArray(data.cookies)
      ? data.cookies.map(normalizeCookie)
      : [];
    this.csp = Array.isArray(data.csp)
      ? data.csp.map(normalizeCsp)
      : [];
    this.createdAt = data.createdAt || Date.now();
    this.updatedAt = data.updatedAt || Date.now();
  }

  get enabled() {
    return this.active;
  }

  set enabled(value) {
    this.active = !!value;
  }

  get primaryRule() {
    if (!this.rules.length) this.rules.push(normalizeRule());
    return this.rules[0];
  }

  get headers() {
    return this.primaryRule.headers.map(header => ({
      id: header.id,
      name: header.name,
      value: header.value,
      note: header.note,
      operation: header.operation,
      enabled: header.enabled,
      direction: header.direction
    }));
  }

  set headers(headers) {
    this.primaryRule.headers = (headers || []).map(normalizeHeader);
    this.updatedAt = Date.now();
  }

  get conditions() {
    return getUserRequestMatches(this.primaryRule).map(condition => ({ ...condition }));
  }

  set conditions(conditions) {
    this.primaryRule.conditions = ensureRequestMatches(conditions || []);
    this.updatedAt = Date.now();
  }

  setEnabled(enabled) {
    this.active = !!enabled;
    this.updatedAt = Date.now();
  }

  toJSON() {
    const data = {
      schemaVersion: SET_SCHEMA_VERSION,
      id: this.id,
      name: this.name,
      active: this.active,
      pageMatches: this.pageMatches.map(match => ({ ...match })),
      rules: this.rules.map(rule => ({
        id: rule.id,
        name: rule.name,
        enabled: rule.enabled,
        conditions: rule.conditions.map(condition => ({ ...condition })),
        headers: rule.headers.map(header => ({ ...header }))
      })),
      createdAt: this.createdAt,
      updatedAt: this.updatedAt
    };
    if (this.redirects.length) data.redirects = this.redirects.map(item => ({ ...item }));
    if (this.cookies.length) data.cookies = this.cookies.map(item => ({ ...item }));
    if (this.csp.length) data.csp = this.csp.map(item => ({ ...item }));
    return data;
  }

  static fromJSON(data) {
    return new HeaderSet(data);
  }

  static duplicate(source, name) {
    const copy = new HeaderSet(source instanceof HeaderSet ? source.toJSON() : source);
    copy.id = makeId('set');
    copy.name = name;
    copy.active = true;
    copy.createdAt = Date.now();
    copy.updatedAt = copy.createdAt;
    copy.pageMatches = copy.pageMatches.map(match => ({ ...match, id: makeId('match') }));
    copy.rules = copy.rules.map(rule => ({
      ...rule,
      id: makeId('rule'),
      conditions: rule.conditions.map(condition => ({ ...condition, id: makeId('match') })),
      headers: rule.headers.map(header => ({ ...header, id: makeId('header') }))
    }));
    const withNewCondition = item => ({
      ...item,
      id: makeId('item'),
      condition: { ...(item.condition || {}), id: makeId('match') }
    });
    copy.redirects = copy.redirects.map(withNewCondition);
    copy.cookies = copy.cookies.map(withNewCondition);
    copy.csp = copy.csp.map(withNewCondition);
    return copy;
  }
}
