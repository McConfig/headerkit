import { HeaderSet } from '../src/core/HeaderSet.js';
import {
  allSetsFileName,
  exportFileName,
  parseSetFile,
  parseTransferFile,
  serializeAllSets,
  serializeSet
} from '../src/core/transfer.js';

function sourceSet() {
  return new HeaderSet({
    name: 'Работа',
    active: true,
    rules: [{
      conditions: [
        { expression: '*.corp.local', enabled: true },
        { expression: 'api.example.com', enabled: false }
      ],
      headers: [
        {
          name: 'X-Debug', value: 'on', note: 'локально\r\nна ноутбуке',
          enabled: true, direction: 'request', operation: 'set'
        },
        {
          name: 'X-Response', value: '', note: '',
          enabled: false, direction: 'response', operation: 'remove'
        }
      ]
    }]
  });
}

test('экспортирует набор в читаемый JSON со всеми полями', () => {
  const json = serializeSet(sourceSet());
  expect(json.endsWith('\n')).toBe(true);
  expect(JSON.parse(json)).toEqual({
    format: 'headerkit',
    version: 1,
    set: {
      name: 'Работа',
      active: true,
      headers: [
        {
          name: 'X-Debug', value: 'on', note: 'локально на ноутбуке',
          enabled: true, direction: 'request', operation: 'set'
        },
        {
          name: 'X-Response', value: '', note: '',
          enabled: false, direction: 'response', operation: 'remove'
        }
      ],
      conditions: [
        { expression: '*.corp.local', enabled: true },
        { expression: 'api.example.com', enabled: false }
      ]
    }
  });
});

test('импортирует собственный экспорт с новыми идентификаторами и включённым набором', () => {
  const original = sourceSet();
  const exported = serializeSet(original);
  const imported = parseSetFile(exported);

  expect(imported.id).not.toBe(original.id);
  expect(imported.active).toBe(true);
  expect(imported.name).toBe('Работа');
  expect(imported.headers).toEqual([
    expect.objectContaining({
      name: 'X-Debug', value: 'on', note: 'локально на ноутбуке',
      direction: 'request', operation: 'set', enabled: true
    }),
    expect.objectContaining({
      name: 'X-Response', value: '', direction: 'response',
      operation: 'remove', enabled: false
    })
  ]);
  expect(imported.conditions).toEqual([
    expect.objectContaining({ expression: '*.corp.local', enabled: true }),
    expect.objectContaining({ expression: 'api.example.com', enabled: false })
  ]);
  expect(serializeSet(imported)).toBe(exported);
});

test('принимает набор без обёртки и выкидывает пустые строки', () => {
  const imported = parseSetFile(JSON.stringify({
    name: 'Без обёртки',
    active: false,
    headers: [
      { name: '', value: '', note: '' },
      { name: 'X-Ok', value: '1' }
    ],
    conditions: [
      { expression: '', enabled: true },
      { expression: 'example.com', enabled: true }
    ]
  }));
  expect(imported.active).toBe(true);
  expect(imported.headers).toHaveLength(1);
  expect(imported.conditions).toHaveLength(1);
});

test('отклоняет повреждённые и чужие файлы', () => {
  expect(() => parseSetFile('{')).toThrow('Файл не является корректным JSON');
  expect(() => parseSetFile('[]')).toThrow('Файл не является корректным JSON');
  expect(() => parseSetFile(JSON.stringify({
    format: 'other', version: 1, set: {}
  }))).toThrow('Формат файла не поддерживается');
  expect(() => parseSetFile(JSON.stringify({
    format: 'headerkit', version: 99, set: {}
  }))).toThrow('Формат файла не поддерживается');
  expect(() => parseSetFile(JSON.stringify({
    v: 3, name: 'x', headers: [], conditions: []
  }))).toThrow('Формат файла не поддерживается');
});

test('отклоняет файл без заголовков, с опасным именем или плохим условием', () => {
  expect(() => parseSetFile(JSON.stringify({
    format: 'headerkit', version: 1, set: { name: 'Пусто', headers: [], conditions: [] }
  }))).toThrow('В файле нет заголовков');
  expect(() => parseSetFile(JSON.stringify({
    format: 'headerkit',
    version: 1,
    set: {
      name: 'Плохой заголовок',
      headers: [{ name: 'Bad Header', value: '1' }],
      conditions: []
    }
  }))).toThrow('Некорректный заголовок «Bad Header»');
  expect(() => parseSetFile(JSON.stringify({
    format: 'headerkit',
    version: 1,
    set: {
      name: 'Плохое условие',
      headers: [{ name: 'X-Test', value: '1' }],
      conditions: [{ expression: 'https://', enabled: true }]
    }
  }))).toThrow('Некорректное условие «https://»');
});

test('отклоняет слишком большой файл', () => {
  const huge = JSON.stringify({
    format: 'headerkit',
    version: 1,
    set: {
      name: 'Большой',
      headers: [{ name: 'X-Test', value: 'x'.repeat(140 * 1024) }],
      conditions: []
    }
  });
  expect(() => parseSetFile(huge)).toThrow('Файл больше 128 КБ');
});

test('формирует безопасное имя файла', () => {
  expect(exportFileName('Работа: прод/тест')).toBe('headerkit-Работа прод тест.json');
  expect(exportFileName('  ')).toBe('headerkit-набор.json');
});


describe('экспорт и импорт всех наборов', () => {
  test('экспортирует все наборы в файл формата версии 2', () => {
    const first = sourceSet();
    const second = new HeaderSet({
      name: 'Дом',
      active: false,
      headers: [{ name: 'X-Home', value: '1', enabled: true }],
      conditions: [{
        expression: '',
        methods: ['POST'],
        resourceTypes: ['xmlhttprequest'],
        party: 'third',
        excludedDomains: ['*.skip.example.com'],
        enabled: true
      }]
    });
    const json = serializeAllSets([first, second], new Date('2026-12-23T10:00:00Z'));
    expect(json.endsWith('\n')).toBe(true);
    const parsedJson = JSON.parse(json);
    expect(parsedJson.format).toBe('headerkit');
    expect(parsedJson.version).toBe(2);
    expect(parsedJson.exportedAt).toBe('2026-12-23T10:00:00.000Z');
    expect(parsedJson.sets).toHaveLength(2);
    expect(parsedJson.sets[1].active).toBe(false);
    expect(parsedJson.sets[1].conditions[0]).toEqual({
      expression: '',
      enabled: true,
      methods: ['POST'],
      resourceTypes: ['xmlhttprequest'],
      party: 'third',
      excludedDomains: ['skip.example.com']
    });

    const parsed = parseTransferFile(json);
    expect(parsed.kind).toBe('sets');
    expect(parsed.sets.map(set => set.name)).toEqual(['Работа', 'Дом']);
    expect(parsed.sets[1].active).toBe(false);
    expect(parsed.sets[1].conditions[0]).toEqual(expect.objectContaining({
      methods: ['POST'],
      resourceTypes: ['xmlhttprequest'],
      party: 'third',
      excludedDomains: ['skip.example.com']
    }));
    expect(serializeSet(parsed.sets[0])).toBe(serializeSet(first));
  });

  test('автоопределяет файл с несколькими наборами без обёртки', () => {
    const parsed = parseTransferFile(JSON.stringify({
      sets: [
        { name: 'Первый', headers: [{ name: 'X-A', value: '1' }], conditions: [] },
        { name: 'Второй', headers: [{ name: 'X-B', value: '2' }], conditions: [] }
      ]
    }));
    expect(parsed.kind).toBe('sets');
    expect(parsed.sets.map(set => set.name)).toEqual(['Первый', 'Второй']);
  });

  test('различает одиночный набор и все наборы', () => {
    expect(parseTransferFile(serializeSet(sourceSet())).kind).toBe('set');
    expect(parseTransferFile(JSON.stringify({
      format: 'headerkit',
      version: 2,
      sets: [{ name: 'Один', headers: [{ name: 'X-A', value: '1' }] }]
    })).kind).toBe('sets');
  });

  test('отклоняет пустой и слишком большой список наборов', () => {
    expect(() => parseTransferFile(JSON.stringify({
      format: 'headerkit',
      version: 2,
      sets: []
    }))).toThrow('В файле нет наборов');
    expect(() => parseTransferFile(JSON.stringify({
      format: 'headerkit',
      version: 2,
      sets: Array.from({ length: 201 }, (_, index) => ({
        name: `Набор ${index}`,
        headers: []
      }))
    }))).toThrow('В файле не может быть больше 200 наборов');
  });

  test('формирует имя файла со всеми наборами по дате', () => {
    expect(allSetsFileName(new Date('2026-12-23T10:00:00Z')))
      .toBe('headerkit-all-2026-12-23.json');
  });
});
