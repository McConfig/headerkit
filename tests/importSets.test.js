import { HeaderSet } from '../src/core/HeaderSet.js';
import { SetStore } from '../src/core/SetStore.js';

function makeStore() {
  const store = new SetStore();
  store.storage = {
    get: jest.fn(async () => undefined),
    set: jest.fn(async () => {}),
    remove: jest.fn(async () => {})
  };
  store.saveSets = jest.fn(async () => {});
  store.saveUiState = jest.fn(async () => {});
  store.sets = [
    new HeaderSet({
      id: 'work',
      name: 'Работа',
      active: true,
      headers: [{ name: 'X-Place', value: 'office', enabled: true }]
    }),
    new HeaderSet({
      id: 'home',
      name: 'Дом',
      active: false,
      headers: [{ name: 'X-Place', value: 'home', enabled: true }]
    })
  ];
  store.uiState = { selectedSetId: 'work', showNotes: false };
  return store;
}

const incoming = name => ({
  name,
  active: true,
  headers: [{ name: 'X-New', value: name, enabled: true }]
});

test('заменяет существующий набор при совпадении имени', async () => {
  const store = makeStore();
  const state = await store.importSets(
    [incoming('работа'), incoming('Новая')],
    { 'работа': 'replace' }
  );
  expect(store.sets).toHaveLength(3);
  expect(store.sets.find(set => set.id === 'work').headers[0].name).toBe('X-New');
  expect(store.sets.some(set => set.name === 'Новая')).toBe(true);
  expect(state.selectedSetId).toBe('work');
  expect(state.canUndoImport).toBe(true);
});

test('переименовывает импортируемый набор при конфликте', async () => {
  const store = makeStore();
  await store.importSets([incoming('Работа')], { 'работа': 'rename' });
  expect(store.sets).toHaveLength(3);
  expect(store.sets[0].headers[0].name).toBe('X-Place');
  expect(store.sets[2].name).toBe('Работа (импорт)');
});

test('добавляет копию с тем же именем при выборе copy', async () => {
  const store = makeStore();
  await store.importSets([incoming('Работа')], { 'работа': 'copy' });
  expect(store.sets).toHaveLength(3);
  expect(store.sets[2].name).toBe('Работа');
  expect(store.sets[2].headers[0].name).toBe('X-New');
});

test('отменяет импорт и восстанавливает снимок состояния', async () => {
  const store = makeStore();
  await store.importSets([incoming('Работа'), incoming('Новая')], {
    'работа': 'replace'
  });
  const undone = await store.undoImport();
  expect(undone.sets.map(set => set.id)).toEqual(['work', 'home']);
  expect(store.sets[0].headers[0].name).toBe('X-Place');
  expect(undone.canUndoImport).toBe(false);
  expect(store.storage.remove).toHaveBeenCalled();
  await expect(store.undoImport()).rejects.toThrow('Нет импорта для отмены');
});

test('откатывает частичный импорт при ошибке', async () => {
  const store = makeStore();
  const tooManyConditions = {
    name: 'Слишком много',
    active: true,
    headers: [{ name: 'X-Test', value: '1', enabled: true }],
    conditions: Array.from({ length: 101 }, (_, index) => ({
      expression: `api-${index}.example.com`,
      enabled: true
    }))
  };
  await expect(store.importSets(
    [incoming('Работа'), tooManyConditions],
    { 'работа': 'replace' }
  )).rejects.toThrow('В наборе может быть не больше 100 условий');
  expect(store.sets.map(set => set.id)).toEqual(['work', 'home']);
  expect(store.sets[0].headers[0].name).toBe('X-Place');
});
