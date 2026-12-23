/**
 * @jest-environment jsdom
 */
import fs from 'node:fs';
import path from 'node:path';
import { HeaderSet } from '../src/core/HeaderSet.js';
import { SetStore } from '../src/core/SetStore.js';
import {
  hasDynamicValue,
  resolveDynamicValue
} from '../src/core/dynamicValues.js';
import {
  applyHeaderPreset,
  getHeaderPreset,
  HEADER_PRESETS
} from '../src/core/presets.js';
import { buildTestResult } from '../src/core/tester.js';
import { parseSetFile, serializeSet } from '../src/core/transfer.js';
import { Popup } from '../src/ui/popup/App.js';

const clone = value => JSON.parse(JSON.stringify(value));

describe('Динамические значения', () => {
  test('подставляет uuid и timestamp и несколько плейсхолдеров', () => {
    expect(hasDynamicValue('plain')).toBe(false);
    expect(hasDynamicValue('{{ uuid }}')).toBe(true);
    let index = 0;
    const options = {
      now: () => 1700000000123,
      uuid: () => `uuid-${++index}`
    };
    expect(resolveDynamicValue('id={{uuid}}/{{uuid}} t={{timestamp}}', options))
      .toBe('id=uuid-1/uuid-2 t=1700000000');
    expect(resolveDynamicValue('plain')).toBe('plain');
  });

  test('DNR-правила и тестер получают подставленные значения, а шаблон остаётся в наборе', () => {
    const set = new HeaderSet({
      name: 'Динамика',
      active: true,
      headers: [
        { name: 'X-Request-Id', value: '{{uuid}}', enabled: true, direction: 'request' },
        { name: 'X-Reply-Time', value: '{{timestamp}}', enabled: true, direction: 'response' },
        { name: 'X-Removed', value: '{{uuid}}', enabled: true, operation: 'remove' }
      ],
      conditions: [{ expression: 'example.com', enabled: true }]
    });
    const rules = new SetStore().buildDnrRules([set]);
    expect(rules).toHaveLength(1);
    const request = rules[0].action.requestHeaders[0];
    expect(request.header).toBe('X-Request-Id');
    expect(request.value).toMatch(/^[0-9a-f-]{36}$/i);
    expect(request.value).not.toContain('{{');
    const response = rules[0].action.responseHeaders[0];
    expect(response.value).toMatch(/^\d{10}$/);
    expect(response.value).not.toContain('{{');
    const removed = rules[0].action.requestHeaders.find(item => item.header === 'X-Removed');
    expect(removed).toEqual({ header: 'X-Removed', operation: 'remove' });

    const result = buildTestResult([set], {
      matchedKeys: new Set([`${set.id}::${set.conditions[0].id}`])
    });
    const finalValues = result.finalHeaders.map(header => header.value);
    expect(finalValues.some(value => /^[0-9a-f-]{36}$/i.test(value))).toBe(true);
    expect(finalValues.every(value => !value.includes('{{'))).toBe(true);

    const json = serializeSet(set);
    const imported = parseSetFile(json);
    expect(imported.headers[0].value).toBe('{{uuid}}');
    expect(serializeSet(imported)).toBe(json);
  });
});

describe('Пресеты заголовков', () => {
  test('содержит CORS, Auth, Cache и User-Agent', () => {
    expect(HEADER_PRESETS.map(preset => preset.id)).toEqual([
      'cors', 'auth', 'cache-request', 'cache-response', 'user-agent'
    ]);
    expect(getHeaderPreset('cors').headers).toHaveLength(4);
    expect(getHeaderPreset('cors').headers.every(header => header.direction === 'response'))
      .toBe(true);
    expect(getHeaderPreset('auth').headers[0].name).toBe('Authorization');
    expect(getHeaderPreset('user-agent').headers[0].name).toBe('User-Agent');
    expect(getHeaderPreset('nope')).toBeNull();
  });

  test('применяет пресет, убирает пустую строку и обновляет совпадающий заголовок', () => {
    const existing = [
      { id: 'blank', name: '', value: '', note: '' },
      {
        id: 'origin',
        name: 'access-control-allow-origin',
        value: 'https://old.test',
        direction: 'response',
        operation: 'append',
        enabled: false
      },
      {
        id: 'request-origin',
        name: 'Access-Control-Allow-Origin',
        value: 'keep',
        direction: 'request',
        operation: 'set',
        enabled: true
      }
    ];
    const result = applyHeaderPreset(existing, getHeaderPreset('cors'));
    expect(result.find(header => header.id === 'blank')).toBeUndefined();
    expect(result).toHaveLength(5);
    expect(result.find(header => header.id === 'origin')).toEqual(
      expect.objectContaining({
        value: '*', direction: 'response', operation: 'set', enabled: true
      })
    );
    expect(result.find(header => header.id === 'request-origin').value).toBe('keep');

    const auth = applyHeaderPreset(result, getHeaderPreset('auth'));
    expect(auth).toHaveLength(6);
    expect(auth.find(header => header.name === 'Authorization').value)
      .toBe('Bearer <токен>');
  });
});

function popupHtml() {
  const source = fs.readFileSync(
    path.resolve(process.cwd(), 'src/ui/popup/popup.html'),
    'utf8'
  );
  const body = source.match(/<body>([\s\S]*?)<\/body>/)?.[1] || '';
  return body.replace(/<script[\s\S]*?<\/script>/g, '');
}

async function createPopup(initial = {}) {
  document.body.innerHTML = popupHtml();
  let persisted = {
    id: 'set_presets',
    name: 'Набор',
    active: false,
    headers: [],
    conditions: [],
    createdAt: 1,
    updatedAt: 1,
    ...initial
  };
  const sendMessage = jest.fn(async message => {
    if (message.action === 'getState') {
      return {
        success: true,
        data: {
          sets: [clone(persisted)],
          selectedSetId: persisted.id,
          showNotes: false,
          theme: 'system'
        }
      };
    }
    if (message.action === 'updateSet') {
      persisted = { ...persisted, ...clone(message.data.config) };
      return { success: true, data: clone(persisted) };
    }
    return { success: false, error: `Unexpected ${message.action}` };
  });
  global.chrome = {
    storage: { local: { get: jest.fn(async () => ({ sets: [clone(persisted)] })) } },
    runtime: { sendMessage }
  };
  globalThis.matchMedia = jest.fn(() => ({ matches: false, addEventListener: jest.fn() }));
  const app = new Popup();
  await app.ready;
  return { app, sendMessage, persisted: () => persisted };
}

afterEach(() => {
  delete global.chrome;
  delete globalThis.matchMedia;
  document.body.innerHTML = '';
  jest.restoreAllMocks();
});

describe('UI пресетов и динамических значений', () => {
  test('кнопка «Пресеты» добавляет CORS в набор и сохраняет', async () => {
    const { app, sendMessage } = await createPopup();
    const button = document.getElementById('presetsBtn');
    expect(button.hidden).toBe(false);
    button.click();
    const dialog = document.querySelector('.hk-presets-modal');
    expect(dialog).not.toBeNull();
    expect(dialog.textContent).toContain('Пресеты заголовков');
    dialog.querySelector('[data-preset-id="cors"]').click();
    await app._lastMutationPromise;

    expect(document.querySelector('.hk-presets-modal')).toBeNull();
    expect(document.querySelectorAll('.hk-header-row')).toHaveLength(4);
    const config = sendMessage.mock.calls
      .filter(([message]) => message.action === 'updateSet').at(-1)[0].data.config;
    expect(config.active).toBe(true);
    expect(config.headers).toEqual(expect.arrayContaining([
      expect.objectContaining({
        name: 'Access-Control-Allow-Origin',
        value: '*',
        direction: 'response',
        operation: 'set',
        enabled: true
      })
    ]));
    expect(config.headers).toHaveLength(4);

    document.querySelector('[data-hk-tab="redirects"]').click();
    expect(button.hidden).toBe(true);
    document.querySelector('[data-hk-tab="headers"]').click();
    expect(button.hidden).toBe(false);
  });

  test('раскрытая строка с {{uuid}} показывает предпросмотр и кнопку пересчёта', async () => {
    const { app, sendMessage } = await createPopup({
      active: true,
      headers: [{
        id: 'dyn', name: 'X-Request-Id', value: '{{uuid}}', enabled: true,
        direction: 'request', operation: 'set'
      }]
    });
    document.querySelector('.hk-header-expand').click();
    const block = document.querySelector('.hk-header-dynamic');
    expect(block.hidden).toBe(false);
    expect(block.textContent).toContain('Динамическое значение');
    expect(block.querySelector('.hk-dynamic-value').textContent)
      .toMatch(/^[0-9a-f-]{36}$/i);
    expect(block.querySelector('.hk-dynamic-value').textContent).not.toContain('{{');

    const updatesBefore = sendMessage.mock.calls
      .filter(([message]) => message.action === 'updateSet').length;
    block.querySelector('.hk-refresh-dynamic').click();
    await app._lastMutationPromise;
    expect(sendMessage.mock.calls
      .filter(([message]) => message.action === 'updateSet').length)
      .toBeGreaterThan(updatesBefore);
    expect(document.querySelector('.hk-header-dynamic').hidden).toBe(false);

    const operation = document.querySelector('.hk-operation');
    operation.value = 'remove';
    operation.dispatchEvent(new Event('change', { bubbles: true }));
    expect(document.querySelector('.hk-header-dynamic').hidden).toBe(true);
  });
});
