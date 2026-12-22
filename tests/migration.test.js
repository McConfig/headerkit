/**
 * Миграция старого хранилища: ключи configs/popupState и поля
 * requestMatches/actions/comment переезжают в sets/uiState и
 * conditions/headers/note.
 */
import { SetStore } from '../src/core/SetStore.js';

const clone = value => JSON.parse(JSON.stringify(value));

function legacyStorage(store) {
  return {
    get: jest.fn(async key => clone(store[key] ?? null)),
    set: jest.fn(async (key, value) => { store[key] = clone(value); }),
    remove: jest.fn(async key => { delete store[key]; })
  };
}

function legacySet() {
  return {
    schemaVersion: 2,
    id: 'set_old',
    name: 'Старый набор',
    active: true,
    pageMatches: [],
    rules: [{
      id: 'rule_old',
      name: '',
      enabled: true,
      requestMatches: [
        { id: 'match_old', expression: '*.old.example', enabled: true }
      ],
      actions: [{
        id: 'action_old',
        type: 'requestHeader',
        operation: 'set',
        name: 'X-Old',
        value: 'value',
        comment: 'старая заметка',
        enabled: true
      }]
    }],
    createdAt: 1,
    updatedAt: 1
  };
}

test('переносит наборы и состояние интерфейса из старых ключей', async () => {
  const store = {
    configs: [legacySet()],
    popupState: { selectedProfileId: 'set_old', showComments: true }
  };
  const service = new SetStore();
  service.storage = legacyStorage(store);

  await service.init();

  expect(service.sets).toHaveLength(1);
  const [set] = service.sets;
  expect(set.name).toBe('Старый набор');
  expect(set.conditions).toHaveLength(1);
  expect(set.conditions[0].expression).toBe('*.old.example');
  expect(set.headers[0]).toMatchObject({
    name: 'X-Old',
    value: 'value',
    note: 'старая заметка',
    direction: 'request'
  });

  expect(store.sets).toHaveLength(1);
  expect(store.configs).toBeUndefined();
  expect(store.uiState.selectedSetId).toBe('set_old');
  expect(store.uiState.showNotes).toBe(true);
  expect(store.popupState).toBeUndefined();
});

test('не трогает данные, если они уже в новом формате', async () => {
  const current = {
    schemaVersion: 3,
    id: 'set_new',
    name: 'Новый набор',
    active: true,
    pageMatches: [],
    rules: [{
      id: 'rule_new', name: '', enabled: true,
      conditions: [{ id: 'm1', expression: '*.new.example', enabled: true }],
      headers: [{ id: 'h1', name: 'X-New', value: '1', note: 'заметка', enabled: true }]
    }],
    createdAt: 2,
    updatedAt: 2
  };
  const store = { sets: [current], uiState: { selectedSetId: 'set_new', showNotes: false } };
  const service = new SetStore();
  service.storage = legacyStorage(store);

  await service.init();

  expect(service.sets).toHaveLength(1);
  expect(service.sets[0].conditions[0].expression).toBe('*.new.example');
  expect(store.uiState.selectedSetId).toBe('set_new');
  expect(store.sets[0].schemaVersion).toBe(3);
});
