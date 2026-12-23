import {
  buildTestResult,
  collectTestJobs,
  evaluateTestLocally,
  testConditionKey
} from '../src/core/tester.js';

function sets() {
  return [
    {
      id: 'set-a',
      name: 'Первый',
      active: true,
      conditions: [],
      headers: [
        { name: 'X-Base', value: '1', enabled: true, direction: 'request' },
        { name: 'X-Dup', value: 'fromA', enabled: true, direction: 'request' }
      ]
    },
    {
      id: 'set-b',
      name: 'Второй',
      active: true,
      conditions: [{ id: 'cond-b', expression: '*.example.com', methods: ['GET'], enabled: true }],
      headers: [
        { name: 'X-Dup', value: 'fromB', enabled: true, direction: 'request' },
        { name: 'X-Resp', value: 'r', enabled: true, direction: 'response' }
      ]
    },
    {
      id: 'set-c',
      name: 'Третий',
      active: true,
      conditions: [{ id: 'cond-c', expression: '', party: 'third', enabled: true }],
      headers: [{ name: 'X-Third', value: '1', enabled: true, direction: 'request' }]
    },
    {
      id: 'set-off',
      name: 'Выключен',
      active: false,
      conditions: [],
      headers: [{ name: 'X-Off', value: '1', enabled: true, direction: 'request' }]
    }
  ];
}

test('собирает задания только по активным условиям', () => {
  const { jobs, autoFireSetIds } = collectTestJobs(sets());
  expect([...autoFireSetIds]).toEqual(['set-a']);
  expect(jobs.map(job => testConditionKey(job.setId, job.condition.id)))
    .toEqual(['set-b::cond-b', 'set-c::cond-c']);
});

test('показывает срабатывающие наборы, итоговые заголовки и конфликты', () => {
  const result = evaluateTestLocally(sets(), {
    url: 'https://api.example.com/v1',
    method: 'GET',
    resourceType: 'main_frame',
    initiatorUrl: 'https://example.com/'
  });
  expect(result.regexUnsupported).toBe(false);
  expect(result.firedSets.map(set => set.id)).toEqual(['set-a', 'set-b']);
  expect(result.firedSets[1].matchedConditionIds).toEqual(['cond-b']);
  expect(result.conflicts).toHaveLength(1);
  expect(result.conflicts[0]).toEqual(expect.objectContaining({
    name: 'X-Dup',
    previousSetName: 'Первый',
    previousValue: 'fromA',
    winnerSetName: 'Второй',
    winnerValue: 'fromB'
  }));
  const final = result.finalHeaders.find(header => header.name === 'X-Dup');
  expect(final.value).toBe('fromB');
  expect(final.setName).toBe('Второй');
  expect(result.finalHeaders.find(header => header.name === 'X-Resp').direction)
    .toBe('response');
  expect(result.finalHeaders.find(header => header.name === 'X-Base').value).toBe('1');
  expect(result.matchedCount).toBe(1);
});

test('учитывает метод и сторону домена в тестере', () => {
  const postResult = evaluateTestLocally(sets(), {
    url: 'https://api.example.com/v1',
    method: 'POST',
    resourceType: 'xmlhttprequest',
    initiatorUrl: 'https://example.com/'
  });
  expect(postResult.firedSets.map(set => set.id)).toEqual(['set-a']);

  const thirdParty = evaluateTestLocally(sets(), {
    url: 'https://api.other.test/v1',
    method: 'GET',
    resourceType: 'main_frame',
    initiatorUrl: 'https://example.com/'
  });
  expect(thirdParty.firedSets.map(set => set.id)).toEqual(['set-a', 'set-c']);
  expect(thirdParty.firedSets[1].matchedConditionIds).toEqual(['cond-c']);
});

test('сообщает о необходимости worker при наличии регулярных выражений', () => {
  const list = [{
    id: 'set-r',
    name: 'Regex',
    active: true,
    conditions: [{ id: 'cond-r', expression: '^https://example\\.com/', enabled: true }],
    headers: [{ name: 'X-R', value: '1', enabled: true }]
  }];
  expect(evaluateTestLocally(list, { url: 'https://example.com/' }))
    .toEqual({ regexUnsupported: true });
});

test('buildTestResult оставляет последний набор победителем по порядку', () => {
  const result = buildTestResult(sets(), {
    matchedKeys: new Set(['set-b::cond-b']),
    autoFireSetIds: new Set(['set-a'])
  });
  expect(result.firedSets.map(set => set.id)).toEqual(['set-a', 'set-b']);
  expect(result.conflicts).toHaveLength(1);
});
