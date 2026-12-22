import { HeaderSet } from '../src/core/HeaderSet.js';
import { SetStore } from '../src/core/SetStore.js';
import { Service } from '../src/background/Service.js';

function sample() {
  return new HeaderSet({
    name: 'QA', active: true,
    headers: [
      { id: 'first', name: 'X-Test', value: 'first', note: 'First test' },
      { id: 'second', name: 'x-test', value: 'winner', note: 'Second test' },
      { id: 'other', name: 'X-Other', value: 'other', enabled: false }
    ]
  });
}

test.each([
  ['Staging\nBackup', 'Staging Backup'],
  ['Staging\r\n\r\nBackup', 'Staging Backup'],
  ['Staging\rBackup', 'Staging Backup'],
  ['Staging\u2028\u2029Backup', 'Staging Backup'],
  ['  Staging  & <Backup> 🟢  ', '  Staging  & <Backup> 🟢  ']
])('normalizes note line breaks across configuration boundaries: %j', (note, expected) => {
  const header = { name: 'X-Test', value: 'keep', note };
  const imported = new HeaderSet({ headers: [header] });
  const stored = HeaderSet.fromJSON({ rules: [{ headers: [{ ...header, type: 'request' }] }] });
  for (const profile of [imported, stored]) {
    expect(profile.headers[0].note).toBe(expected);
    profile.headers = profile.headers;
    expect(HeaderSet.fromJSON(profile.toJSON()).headers[0].note).toBe(expected);
    expect(HeaderSet.duplicate(profile, 'Copy').headers[0].note).toBe(expected);
    expect(profile.headers[0].value).toBe('keep');
  }
});

test('natural sorting survives storage and duplication and the last enabled duplicate still wins', () => {
  const profile = sample();
  const service = new SetStore();
  const rules = service.buildDnrRules([profile]);
  profile.headers = [...profile.headers].reverse();
  const restored = HeaderSet.fromJSON(profile.toJSON());
  expect(restored.headers.map(header => header.id)).toEqual(['other', 'second', 'first']);
  expect(restored.headers.map(header => header.note)).toEqual(['', 'Second test', 'First test']);
  expect(restored.primaryRule.headers.map(action => action.id)).toEqual(['other', 'second', 'first']);
  expect(restored.toJSON().rules[0].headers.every(action => !('displayOrder' in action))).toBe(true);
  expect(service.buildDnrRules([restored])[0].action.requestHeaders).toEqual([
    { header: 'X-Test', operation: 'set', value: 'first' }
  ]);
  expect(rules[0].action.requestHeaders).toEqual([
    { header: 'x-test', operation: 'set', value: 'winner' }
  ]);
  const duplicate = HeaderSet.duplicate(restored, 'Copy');
  expect(duplicate.headers.map(header => header.value)).toEqual(['other', 'winner', 'first']);
  expect(duplicate.headers[2].note).toBe('First test');
  expect(duplicate.headers[2].id).not.toBe('first');
  expect(service.enabledHeaderActions(duplicate.primaryRule)).toEqual(
    service.enabledHeaderActions(profile.primaryRule)
  );
});

test('edits, additions, and deletion preserve natural order after sorting', () => {
  const profile = sample();
  profile.headers = [...profile.headers].reverse();
  profile.headers = profile.headers.map(header => ({ ...header, note: 'Updated' }));
  profile.headers = [...profile.headers, { id: 'new', name: 'X-Test', value: 'new winner' }];
  expect(profile.primaryRule.headers.map(action => action.id)).toEqual(['other', 'second', 'first', 'new']);
  profile.headers = profile.headers.filter(header => header.id !== 'second');
  expect(profile.primaryRule.headers.map(action => action.id)).toEqual(['other', 'first', 'new']);
  expect(profile.headers.map(header => header.id)).toEqual(['other', 'first', 'new']);
  const service = new SetStore();
  expect(service.enabledHeaderActions(profile.primaryRule).requestHeaders[0].value).toBe('new winner');
});

test('moving a frequently used IP before disabled alternatives keeps the same effective value', () => {
  const profile = new HeaderSet({ active: true, headers: [
    { id: 'a', name: 'X-Forwarded-For', value: '192.0.2.1', enabled: false, note: 'Occasional' },
    { id: 'b', name: 'x-forwarded-for', value: '192.0.2.2', enabled: true, note: 'Frequent' },
    { id: 'c', name: 'X-Forwarded-For', value: '192.0.2.3', enabled: false, note: 'Backup' }
  ] });
  const service = new SetStore();
  const rules = service.buildDnrRules([profile]);
  const [a, b, c] = profile.headers;
  profile.headers = [b, a, c];
  const restored = HeaderSet.fromJSON(profile.toJSON());
  expect(restored.headers.map(header => [header.id, header.enabled, header.note])).toEqual([
    ['b', true, 'Frequent'], ['a', false, 'Occasional'], ['c', false, 'Backup']
  ]);
  expect(service.buildDnrRules([restored])).toEqual(rules);
});

test('reordering different Header names keeps all effective values', () => {
  const profile = new HeaderSet({ headers: [
    { name: 'X-A', value: '1' }, { name: 'X-B', value: '2' }
  ] });
  profile.headers = [...profile.headers].reverse();
  expect(new SetStore().enabledHeaderActions(profile.primaryRule).requestHeaders).toEqual([
    { header: 'X-B', operation: 'set', value: '2' },
    { header: 'X-A', operation: 'set', value: '1' }
  ]);
});

test('old profiles retain their order and comments never become request fields', () => {
  const profile = new HeaderSet({ rules: [{ headers: [
    { id: 'a', type: 'request', name: 'X-Test', value: '1', note: 'local\nnotes' },
    { id: 'b', type: 'request', name: 'X-Other', value: '2' }
  ] }] });
  expect(profile.headers.map(header => header.id)).toEqual(['a', 'b']);
  expect(profile.headers[1].note).toBe('');
  expect(new SetStore().enabledHeaderActions(profile.primaryRule).requestHeaders).toEqual([
    { header: 'X-Test', operation: 'set', value: '1' },
    { header: 'X-Other', operation: 'set', value: '2' }
  ]);
});

test('import does not replace a profile whose only content is a hidden note', () => {
  const service = new SetStore();
  service.sets = [new HeaderSet({ headers: [{ name: '', value: '', note: 'Keep this note' }] })];
  expect(service.replaceableEmptySet()).toBeNull();
});

test('global Comments preference survives selection, profile deletion, and worker reload', async () => {
  const store = {};
  const storage = {
    set: jest.fn(async (key, value) => { store[key] = JSON.parse(JSON.stringify(value)); }),
    get: jest.fn(async key => store[key])
  };
  const service = new SetStore();
  service.storage = storage;
  service.sets = [sample()];
  expect(service.getState().showNotes).toBe(false);
  await service.setShowNotes(true);
  await service.selectSet(service.sets[0].id);
  await service.deleteSet(service.sets[0].id);
  const restored = new SetStore();
  restored.storage = storage;
  await restored.init();
  expect(restored.getState().showNotes).toBe(true);
  expect(restored.uiState.notesPreferenceSet).toBe(true);
  expect(restored.sets[0].toJSON()).not.toHaveProperty('showNotes');
  expect(restored.sets[0].toJSON()).not.toHaveProperty('notesPreferenceSet');
});

test('loading, editing, and duplicating existing comments leaves the untouched default hidden', async () => {
  const store = { sets: [sample().toJSON()] };
  const service = new SetStore();
  service.storage = {
    get: jest.fn(async key => store[key]),
    set: jest.fn(async (key, value) => { store[key] = value; })
  };
  await service.init();
  expect(service.getState().showNotes).toBe(false);
  await service.updateSet(service.sets[0].id, { name: 'Updated' });
  await service.duplicateSet(service.sets[0].id);
  await service.addSet(sample().toJSON());
  expect(service.getState().showNotes).toBe(false);
  expect(service.uiState.notesPreferenceSet).toBe(false);
});

test('preference failure restores the prior value and does not rebuild network rules', async () => {
  const service = new SetStore();
  service.storage = { set: jest.fn(async () => { throw new Error('storage unavailable'); }) };
  service.updateNetworkRules = jest.fn();
  const background = new Service(service);
  const respond = jest.fn();
  jest.spyOn(console, 'error').mockImplementation(() => {});
  try {
    await background.handleMessage({ action: 'setShowNotes', data: { showNotes: true } }, {}, respond);
    expect(respond).toHaveBeenCalledWith(expect.objectContaining({ success: false }));
    expect(service.getState().showNotes).toBe(false);
    expect(service.uiState.notesPreferenceSet).toBe(false);
    expect(service.updateNetworkRules).not.toHaveBeenCalled();
    await expect(service.setShowNotes('yes')).rejects.toThrow('boolean');
  } finally {
    jest.restoreAllMocks();
  }
});

test('a failed order save leaves the previous order in the background state', async () => {
  const service = new SetStore();
  const profile = sample();
  service.sets = [profile];
  service.storage = { set: jest.fn(async () => { throw new Error('storage unavailable'); }) };
  await expect(service.updateSet(profile.id, { headers: [...profile.headers].reverse() }))
    .rejects.toThrow('storage unavailable');
  expect(service.getSetById(profile.id).headers.map(header => header.id))
    .toEqual(['first', 'second', 'other']);
});
