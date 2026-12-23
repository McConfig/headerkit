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
  for (const set of sets) {
    if (set?.active !== true) continue;
    const active = (set.conditions || [])
      .map(condition => normalizeRequestMatch(condition))
      .filter(isActiveTestCondition);
    if (!active.length) {
      autoFireSetIds.add(set.id);
      continue;
    }
    for (const condition of active) {
      jobs.push({
        key: testConditionKey(set.id, condition.id),
        setId: set.id,
        condition
      });
    }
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
    const value = String(header.value ?? '');
    if (ValidationUtils.validateHeaderName(name).length) continue;
    if (ValidationUtils.validateHeaderValue(value).length) continue;
    const direction = header.direction === 'response' ? 'response' : 'request';
    const key = `${direction}::${name.toLowerCase()}`;
    byKey.set(key, {
      name,
      value,
      direction,
      operation: header.operation || 'set'
    });
  }
  return [...byKey.values()];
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
    if (!fires) return;
    matchedCount += matchedConditions.length;
    firedSets.push({
      id: set.id,
      name: set.name,
      order,
      matchedConditions,
      headers: effectiveSetHeaders(set)
    });
  });

  const finalByKey = new Map();
  const conflicts = [];
  firedSets.forEach(firedSet => {
    firedSet.headers.forEach(header => {
      const key = `${header.direction}::${header.name.toLowerCase()}`;
      const previous = finalByKey.get(key);
      if (previous && previous.value !== header.value) {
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
        setName: firedSet.name
      });
    });
  });

  return {
    firedSets: firedSets.map(set => ({
      id: set.id,
      name: set.name,
      order: set.order,
      matchedConditionIds: set.matchedConditions.map(condition => condition.id),
      headers: set.headers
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
