/**
 * @jest-environment jsdom
 */
import fs from 'node:fs';
import path from 'node:path';
import { Popup } from '../src/ui/popup/App.js';
import { SetStore } from '../src/core/SetStore.js';

function html() {
  const source = fs.readFileSync(
    path.resolve(process.cwd(), 'src/ui/popup/popup.html'),
    'utf8'
  );
  const body = source.match(/<body>([\s\S]*?)<\/body>/)?.[1] || '';
  return body.replace(/<script[\s\S]*?<\/script>/g, '');
}

function clone(value) {
  return JSON.parse(JSON.stringify(value));
}

function makeConfig(overrides = {}) {
  return {
    id: 'set_test',
    name: 'Набор',
    active: false,
    headers: [],
    conditions: [],
    createdAt: 1,
    updatedAt: 1,
    ...overrides
  };
}

async function createApp(initial = {}) {
  document.body.innerHTML = html();
  let persisted = makeConfig(clone(initial));
  const sendMessage = jest.fn(async message => {
    switch (message.action) {
    case 'getState':
      return {
        success: true,
        data: { sets: [clone(persisted)], selectedSetId: persisted.id, showNotes: false }
      };
    case 'updateSet': {
      persisted = { ...persisted, ...clone(message.data.config) };
      return { success: true, data: clone(persisted) };
    }
    default:
      return { success: false, error: `Unexpected ${message.action}` };
    }
  });
  global.chrome = {
    storage: { local: { get: jest.fn(async () => ({ sets: [clone(persisted)] })) } },
    runtime: { sendMessage }
  };
  const app = new Popup();
  await app.ready;
  return { app, sendMessage, persisted: () => persisted };
}

afterEach(() => {
  delete global.chrome;
  document.body.innerHTML = '';
  jest.restoreAllMocks();
});

test('UI заголовка сохраняет направление и операцию, показывает ошибку append', async () => {
  const { app, sendMessage } = await createApp({
    active: true,
    headers: [{ id: 'h1', name: 'X-Test', value: '1', enabled: true }]
  });
  const row = document.querySelector('.hk-header-row');
  expect(row.querySelector('.hk-direction').value).toBe('request');
  expect(row.querySelector('.hk-operation').value).toBe('set');
  expect(row.querySelector('.hk-op-error').hidden).toBe(true);

  const operation = row.querySelector('.hk-operation');
  operation.value = 'append';
  operation.dispatchEvent(new Event('change', { bubbles: true }));
  await app._lastMutationPromise;
  expect(document.querySelector('.hk-op-error').hidden).toBe(false);
  expect(document.querySelector('.hk-op-error').textContent).toContain('X-Test');
  expect(sendMessage.mock.calls.at(-1)[0].data.config.headers[0]).toEqual(
    expect.objectContaining({ name: 'X-Test', operation: 'append', direction: 'request' })
  );

  const direction = document.querySelector('.hk-direction');
  direction.value = 'response';
  direction.dispatchEvent(new Event('change', { bubbles: true }));
  await app._lastMutationPromise;
  expect(document.querySelector('.hk-op-error').hidden).toBe(true);
  expect(app.currentSet.headers[0]).toEqual(
    expect.objectContaining({ direction: 'response', operation: 'append' })
  );
});

test('вкладка редиректов создаёт правило и компилирует его в DNR', async () => {
  const { app, sendMessage } = await createApp();
  expect(document.getElementById('hkTabs').hidden).toBe(false);
  document.querySelector('[data-hk-tab="redirects"]').click();
  expect(document.getElementById('redirectsSection').hidden).toBe(false);
  expect(document.getElementById('headers').hidden).toBe(true);
  expect(document.getElementById('redirectsList').textContent.trim())
    .toBe('Редиректов пока нет');
  expect(document.querySelectorAll('.hk-redirect-row')).toHaveLength(0);
  expect(document.getElementById('addRedirectBtn').textContent.trim()).toBe('Редирект');
  expect(document.getElementById('addRedirectBtn').hidden).toBe(false);
  expect(document.getElementById('addHeaderBtn').hidden).toBe(true);

  const updatesBeforeAdd = sendMessage.mock.calls
    .filter(([message]) => message.action === 'updateSet').length;
  document.getElementById('addRedirectBtn').click();
  expect(sendMessage.mock.calls
    .filter(([message]) => message.action === 'updateSet').length)
    .toBe(updatesBeforeAdd);
  const target = document.querySelector('.hk-redirect-target');
  target.value = 'https://new.example.com/$1';
  target.dispatchEvent(new Event('input', { bubbles: true }));
  await app._lastMutationPromise;
  const condition = document.querySelector('.hk-redirect-row .hk-item-condition');
  condition.value = 'https://old.example.com/*';
  condition.dispatchEvent(new Event('input', { bubbles: true }));
  await app._lastMutationPromise;

  const config = sendMessage.mock.calls.at(-1)[0].data.config;
  expect(config.active).toBe(true);
  expect(config.redirects[0]).toEqual(expect.objectContaining({
    target: 'https://new.example.com/$1',
    condition: expect.objectContaining({ expression: 'https://old.example.com/*' })
  }));
  const rules = new SetStore().buildDnrRules([app.currentSet]);
  expect(rules).toHaveLength(1);
  expect(rules[0].action).toEqual({
    type: 'redirect',
    redirect: { regexSubstitution: 'https://new.example.com/\\1' }
  });
});

test('редактор Cookie переключает Cookie и Set-Cookie и сохраняет атрибуты', async () => {
  const { app, sendMessage } = await createApp();
  document.querySelector('[data-hk-tab="cookies"]').click();
  document.getElementById('addCookieBtn').click();
  expect(document.querySelector('.hk-cookie-row .hk-cookie-direction').value).toBe('request');
  expect(document.querySelector('.hk-cookie-attrs')).toBeNull();

  const direction = document.querySelector('.hk-cookie-direction');
  direction.value = 'response';
  direction.dispatchEvent(new Event('change', { bubbles: true }));
  await app._lastMutationPromise;
  expect(document.querySelector('.hk-cookie-row .hk-cookie-attrs')).not.toBeNull();

  const name = document.querySelector('.hk-cookie-name');
  name.value = 'sid';
  name.dispatchEvent(new Event('input', { bubbles: true }));
  await app._lastMutationPromise;
  const value = document.querySelector('.hk-cookie-value');
  value.value = 'abc';
  value.dispatchEvent(new Event('input', { bubbles: true }));
  await app._lastMutationPromise;
  const path = document.querySelector('.hk-cookie-row [data-field="path"]');
  path.value = '/app';
  path.dispatchEvent(new Event('input', { bubbles: true }));
  await app._lastMutationPromise;
  const secure = document.querySelector('.hk-cookie-row [data-field="secure"]');
  secure.checked = true;
  secure.dispatchEvent(new Event('change', { bubbles: true }));
  await app._lastMutationPromise;

  const config = sendMessage.mock.calls.at(-1)[0].data.config;
  expect(config.cookies[0]).toEqual(expect.objectContaining({
    direction: 'response',
    operation: 'set',
    name: 'sid',
    value: 'abc',
    path: '/app',
    secure: true
  }));
  const rules = new SetStore().buildDnrRules([app.currentSet]);
  expect(rules[0].action.responseHeaders[0]).toEqual({
    header: 'Set-Cookie',
    operation: 'set',
    value: 'sid=abc; Path=/app; Secure'
  });
});

test('конструктор CSP собирает строку и сохраняет директивы', async () => {
  const { app, sendMessage } = await createApp();
  document.querySelector('[data-hk-tab="csp"]').click();
  document.getElementById('addCspBtn').click();
  const script = document.querySelector('[data-field="directive:script-src"]');
  script.value = "'self' https://cdn.example.com";
  script.dispatchEvent(new Event('input', { bubbles: true }));
  await app._lastMutationPromise;
  const extra = document.querySelector('.hk-csp-extra');
  extra.value = 'upgrade-insecure-requests';
  extra.dispatchEvent(new Event('input', { bubbles: true }));
  await app._lastMutationPromise;

  expect(document.querySelector('.hk-csp-preview-value').textContent)
    .toBe("default-src 'self'; script-src 'self' https://cdn.example.com; upgrade-insecure-requests");
  const config = sendMessage.mock.calls.at(-1)[0].data.config;
  expect(config.csp[0]).toEqual(expect.objectContaining({
    mode: 'enforce',
    extra: 'upgrade-insecure-requests',
    directives: expect.objectContaining({ 'script-src': "'self' https://cdn.example.com" })
  }));
  const rules = new SetStore().buildDnrRules([app.currentSet]);
  expect(rules[0].action.responseHeaders[0].header).toBe('Content-Security-Policy');
});

test('шеврон раскрывает и сворачивает направление с операцией', async () => {
  await createApp({
    active: true,
    headers: [{ id: 'h1', name: 'X-Test', value: '1', enabled: true }]
  });
  const row = () => document.querySelector('.hk-header-row');
  expect(row().classList.contains('is-collapsed')).toBe(true);
  expect(row().querySelector('.hk-header-meta').hidden).toBe(true);
  expect(row().querySelector('.hk-header-expand').getAttribute('aria-expanded')).toBe('false');

  row().querySelector('.hk-header-expand').click();
  expect(row().classList.contains('is-collapsed')).toBe(false);
  expect(row().querySelector('.hk-header-meta').hidden).toBe(false);
  expect(row().querySelector('.hk-header-expand').getAttribute('aria-expanded')).toBe('true');

  row().querySelector('.hk-header-expand').click();
  expect(row().querySelector('.hk-header-meta').hidden).toBe(true);
  expect(row().querySelector('.hk-header-expand').getAttribute('aria-expanded')).toBe('false');
});


test('пустая сохранённая запись редиректа не показывается при загрузке', async () => {
  const { app } = await createApp({
    active: true,
    headers: [],
    redirects: [{
      id: 'redirect_empty',
      enabled: true,
      target: '',
      condition: { expression: '', enabled: true }
    }]
  });
  expect(app.currentSet.redirects).toHaveLength(0);
  document.querySelector('[data-hk-tab="redirects"]').click();
  expect(document.querySelectorAll('.hk-redirect-row')).toHaveLength(0);
  expect(document.getElementById('redirectsList').textContent.trim())
    .toBe('Редиректов пока нет');
});


test('удаление последнего CSP и редиректа не возвращает их после переключения вкладок', async () => {
  const { app, sendMessage } = await createApp();

  document.querySelector('[data-hk-tab="csp"]').click();
  document.getElementById('addCspBtn').click();
  expect(document.querySelectorAll('.hk-csp-row')).toHaveLength(1);
  document.querySelector('.hk-remove-csp').click();
  await app._lastMutationPromise;
  const cspUpdate = sendMessage.mock.calls
    .filter(([message]) => message.action === 'updateSet').at(-1)[0];
  expect(cspUpdate.data.config.csp).toEqual([]);
  expect(app.currentSet.csp).toEqual([]);

  document.querySelector('[data-hk-tab="redirects"]').click();
  expect(document.querySelectorAll('.hk-csp-row')).toHaveLength(0);
  expect(document.getElementById('redirectsList').textContent.trim())
    .toBe('Редиректов пока нет');

  document.getElementById('addRedirectBtn').click();
  const target = document.querySelector('.hk-redirect-target');
  target.value = 'https://new.example.com/';
  target.dispatchEvent(new Event('input', { bubbles: true }));
  await app._lastMutationPromise;
  expect(document.querySelectorAll('.hk-redirect-row')).toHaveLength(1);
  document.querySelector('.hk-remove-redirect').click();
  await app._lastMutationPromise;
  const redirectUpdate = sendMessage.mock.calls
    .filter(([message]) => message.action === 'updateSet').at(-1)[0];
  expect(redirectUpdate.data.config.redirects).toEqual([]);
  expect(app.currentSet.redirects).toEqual([]);

  document.querySelector('[data-hk-tab="cookies"]').click();
  document.querySelector('[data-hk-tab="redirects"]').click();
  expect(document.querySelectorAll('.hk-redirect-row')).toHaveLength(0);
  expect(document.getElementById('redirectsList').textContent.trim())
    .toBe('Редиректов пока нет');

  document.querySelector('[data-hk-tab="csp"]').click();
  expect(document.querySelectorAll('.hk-csp-row')).toHaveLength(0);
  expect(document.getElementById('cspList').textContent.trim())
    .toBe('Политик CSP пока нет');
});
