/**
 * Расчёт результата проверки URL по всем наборам.
 *
 * Чистые функции без Chrome API: попап использует их для синхронной
 * проверки без регулярных выражений и для сборки итогового результата
 * после ответа worker.
 */
import {
  hasConditionConstraints,
  normalizeRequestMatch,
  requestMatchMatchesUrl
} from './conditions.js';
import { ValidationUtils } from './validation.js';
import { normalizeHeaderOperation } from './operations.js';
import { normalizeRedirect } from './redirects.js';
import { normalizeCookie, cookieToHeaderAction } from './cookies.js';
import { normalizeCsp, cspToHeaderAction } from './csp.js';
import { resolveDynamicValue } from './dynamicValues.js';

export function testConditionKey(setId, conditionId) {
  return `${setId}::${conditionId}`;
}

function isActiveTestCondition(condition) {
  return condition.enabled !== false
    && condition.validation.valid
    && (String(condition.expression || '').trim()
      || hasConditionConstraints(condition));
}

export function collectTestJobs(sets = []) {
  const jobs = [];
  const autoFireSetIds = new Set();
  const seen = new Set();
  const addJob = (setId, condition) => {
    const key = testConditionKey(setId, condition.id);
    if (seen.has(key)) return;
    seen.add(key);
    jobs.push({ key, setId, condition });
  };
  for (const set of sets) {
    if (set?.active !== true) continue;
    const active = (set.conditions || [])
      .map(condition => normalizeRequestMatch(condition))
      .filter(isActiveTestCondition);
    if (!active.length) autoFireSetIds.add(set.id);
    active.forEach(condition => addJob(set.id, condition));
    const items = [
      ...(set.redirects || []),
      ...(set.cookies || []),
      ...(set.csp || [])
    ];
    items.forEach(item => {
      if (item?.enabled === false) return;
      const condition = item?.condition
        ? normalizeRequestMatch(item.condition)
        : null;
      if (condition && isActiveTestCondition(condition)) {
        addJob(set.id, condition);
      }
    });
  }
  return { jobs, autoFireSetIds };
}

export function hasRegexJobs(jobs = []) {
  return jobs.some(job => job.condition?.effectiveType === 'regex');
}

function effectiveSetHeaders(set) {
  const byKey = new Map();
  for (const header of set?.headers || []) {
    if (header?.enabled === false) continue;
    const name = String(header.name || '').trim();
    const value = resolveDynamicValue(header.value ?? '');
    if (ValidationUtils.validateHeaderName(name).length) continue;
    if (ValidationUtils.validateHeaderValue(value).length) continue;
    const direction = header.direction === 'response' ? 'response' : 'request';
    const operation = normalizeHeaderOperation(header.operation);
    const key = `${direction}::${name.toLowerCase()}`;
    byKey.set(key, {
      name,
      value: operation === 'remove' ? '' : value,
      direction,
      operation
    });
  }
  return [...byKey.values()];
}

function itemMatches(setId, item, matchedKeys) {
  if (!item || item.enabled === false) return false;
  if (!item.condition) return true;
  const condition = normalizeRequestMatch(item.condition);
  if (!isActiveTestCondition(condition)) return true;
  return matchedKeys.has(testConditionKey(setId, condition.id));
}

function matchedSetItems(set, matchedKeys) {
  const redirects = (set.redirects || [])
    .map(normalizeRedirect)
    .filter(item => item.enabled !== false
      && itemMatches(set.id, item, matchedKeys)
      && !!item.target);
  const cookies = (set.cookies || [])
    .map(normalizeCookie)
    .filter(item => itemMatches(set.id, item, matchedKeys))
    .map(item => ({ cookie: item, action: cookieToHeaderAction(item) }))
    .filter(item => item.action);
  const csp = (set.csp || [])
    .map(normalizeCsp)
    .filter(item => itemMatches(set.id, item, matchedKeys))
    .map(item => ({ rule: item, action: cspToHeaderAction(item) }))
    .filter(item => item.action);
  return { redirects, cookies, csp };
}

export function buildTestResult(sets = [], {
  matchedKeys = new Set(),
  autoFireSetIds = new Set()
} = {}) {
  const firedSets = [];
  let matchedCount = 0;

  sets.forEach((set, order) => {
    if (set?.active !== true) return;
    const active = (set.conditions || [])
      .map(condition => normalizeRequestMatch(condition))
      .filter(isActiveTestCondition);
    let matchedConditions = [];
    let fires = false;
    if (!active.length) {
      fires = autoFireSetIds.has(set.id);
    } else {
      matchedConditions = active.filter(condition =>
        matchedKeys.has(testConditionKey(set.id, condition.id))
      );
      fires = matchedConditions.length > 0;
    }
    const items = matchedSetItems(set, matchedKeys);
    if (items.redirects.length || items.cookies.length || items.csp.length) {
      fires = true;
    }
    if (!fires) return;
    matchedCount += matchedConditions.length;
    firedSets.push({
      id: set.id,
      name: set.name,
      order,
      matchedConditions,
      headers: effectiveSetHeaders(set),
      redirects: items.redirects,
      cookies: items.cookies,
      csp: items.csp
    });
  });

  const finalByKey = new Map();
  const conflicts = [];
  const applyHeader = (firedSet, header, source) => {
    const key = `${header.direction}::${header.name.toLowerCase()}`;
    const previous = finalByKey.get(key);
    if (previous && previous.value !== header.value
      && previous.operation !== 'remove' && header.operation !== 'remove') {
      conflicts.push({
        name: header.name,
        direction: header.direction,
        previousSetId: previous.setId,
        previousSetName: previous.setName,
        previousValue: previous.value,
        winnerSetId: firedSet.id,
        winnerSetName: firedSet.name,
        winnerValue: header.value
      });
    }
    finalByKey.set(key, {
      ...header,
      setId: firedSet.id,
      setName: firedSet.name,
      source
    });
  };
  firedSets.forEach(firedSet => {
    firedSet.headers.forEach(header => applyHeader(firedSet, header, 'header'));
    firedSet.cookies.forEach(({ action }) => applyHeader(firedSet, {
      name: action.name,
      value: action.value || '',
      direction: action.direction,
      operation: action.operation
    }, 'cookie'));
    firedSet.csp.forEach(({ action }) => applyHeader(firedSet, {
      name: action.name,
      value: action.value || '',
      direction: action.direction,
      operation: action.operation
    }, 'csp'));
  });

  return {
    firedSets: firedSets.map(set => ({
      id: set.id,
      name: set.name,
      order: set.order,
      matchedConditionIds: set.matchedConditions.map(condition => condition.id),
      headers: set.headers,
      redirects: set.redirects.map(item => ({
        id: item.id,
        target: item.target,
        note: item.note
      })),
      cookies: set.cookies.map(({ action }) => ({
        direction: action.direction,
        operation: action.operation,
        name: action.name,
        value: action.value || ''
      })),
      csp: set.csp.map(({ action }) => ({
        header: action.name,
        value: action.value
      }))
    })),
    finalHeaders: [...finalByKey.values()],
    conflicts,
    matchedCount
  };
}

export function evaluateTestLocally(sets = [], request = {}) {
  const { jobs, autoFireSetIds } = collectTestJobs(sets);
  if (hasRegexJobs(jobs)) return { regexUnsupported: true };
  const matchedKeys = new Set();
  for (const job of jobs) {
    if (requestMatchMatchesUrl(job.condition, request.url, request)) {
      matchedKeys.add(job.key);
    }
  }
  return {
    regexUnsupported: false,
    ...buildTestResult(sets, { matchedKeys, autoFireSetIds })
  };
}
