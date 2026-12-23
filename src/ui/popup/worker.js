import {
  normalizeRequestMatch,
  requestMatchMatchesUrl
} from '../../core/conditions.js';
import { collectTestJobs } from '../../core/tester.js';

function postResult(runId, filterId, matches, setId) {
  const message = {
    type: 'result',
    runId,
    filterId,
    matches
  };
  if (setId !== undefined) message.setId = setId;
  self.postMessage(message);
}

function postStarted(runId, filterId, setId) {
  const message = { type: 'started', runId, filterId };
  if (setId !== undefined) message.setId = setId;
  self.postMessage(message);
}

self.addEventListener('message', event => {
  const runId = event.data?.runId;
  const candidateUrl = String(event.data?.candidateUrl || '');
  const request = event.data?.request || {};

  if (Array.isArray(event.data?.sets)) {
    const { jobs } = collectTestJobs(event.data.sets);
    jobs.forEach(job => {
      postStarted(runId, job.condition.id, job.setId);
      let matches = false;
      try {
        matches = requestMatchMatchesUrl(job.condition, candidateUrl, request);
      } catch (_) {
        matches = false;
      }
      postResult(runId, job.condition.id, matches, job.setId);
    });
    self.postMessage({ type: 'done', runId });
    return;
  }

  // Совместимый протокол: список условий одного набора без setId.
  const filters = Array.isArray(event.data?.conditions)
    ? event.data.conditions
    : Array.isArray(event.data?.filters)
      ? event.data.filters
      : [];

  filters.forEach(filterData => {
    const filter = normalizeRequestMatch(filterData);
    postStarted(runId, filter.id);
    postResult(runId, filter.id, requestMatchMatchesUrl(
      filter,
      candidateUrl,
      request
    ));
  });

  self.postMessage({ type: 'done', runId });
});
