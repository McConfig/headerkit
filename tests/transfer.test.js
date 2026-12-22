import { HeaderSet } from '../src/core/HeaderSet.js';
import {
  exportFileName,
  parseSetFile,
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
