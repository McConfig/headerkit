/**
 * @jest-environment jsdom
 */
import fs from 'node:fs';
import path from 'node:path';
import { SetStore } from '../src/core/SetStore.js';
import { Popup } from '../src/ui/popup/App.js';

const clone = value => JSON.parse(JSON.stringify(value));

function memoryStorage(store) {
  return {
    get: jest.fn(async key => clone(store[key] ?? null)),
    set: jest.fn(async (key, value) => { store[key] = clone(value); }),
    remove: jest.fn(async key => { delete store[key]; })
  };
}

describe('Выбор темы в хранилище', () => {
  test('по умолчанию системная тема, setTheme сохраняет и восстанавливает выбор', async () => {
    const store = {};
    const service = new SetStore();
    service.storage = memoryStorage(store);
    await service.init();
    expect(service.getState().theme).toBe('system');

    await service.setTheme('light');
    expect(service.getState().theme).toBe('light');
    expect(store.uiState.theme).toBe('light');

    const restored = new SetStore();
    restored.storage = memoryStorage(store);
    await restored.init();
    expect(restored.getState().theme).toBe('light');

    await restored.setTheme('dark');
    expect(restored.getState().theme).toBe('dark');
    await expect(restored.setTheme('blue')).rejects.toThrow('Theme');
  });

  test('некорректное значение в хранилище считается системной темой', async () => {
    const service = new SetStore();
    service.storage = memoryStorage({ uiState: { theme: 'neon' } });
    await service.init();
    expect(service.getState().theme).toBe('system');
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

async function createPopup({ storedTheme = 'system', systemDark = true } = {}) {
  document.documentElement.removeAttribute('data-theme');
  document.body.innerHTML = popupHtml();
  let theme = storedTheme;
  const config = {
    id: 'set_theme', name: 'Набор', active: false,
    headers: [], conditions: [], createdAt: 1, updatedAt: 1
  };
  const sendMessage = jest.fn(async message => {
    if (message.action === 'getState') {
      return {
        success: true,
        data: {
          sets: [clone(config)],
          selectedSetId: config.id,
          showNotes: false,
          theme
        }
      };
    }
    if (message.action === 'setTheme') {
      theme = message.data.theme;
      return { success: true, data: { theme } };
    }
    return { success: false, error: `Unexpected ${message.action}` };
  });
  global.chrome = {
    storage: { local: { get: jest.fn(async () => ({ sets: [clone(config)] })) } },
    runtime: { sendMessage }
  };
  globalThis.matchMedia = jest.fn(() => ({
    matches: systemDark,
    addEventListener: jest.fn()
  }));
  const app = new Popup();
  await app.ready;
  return { app, sendMessage, theme: () => theme };
}

afterEach(() => {
  delete global.chrome;
  delete globalThis.matchMedia;
  document.documentElement.removeAttribute('data-theme');
  document.body.innerHTML = '';
  jest.restoreAllMocks();
});

describe('Кнопка солнце/месяц в попапе', () => {
  test('в системной тёмной теме показывает солнце и переключает на светлую', async () => {
    const { sendMessage, theme } = await createPopup({ systemDark: true });
    const button = document.getElementById('themeBtn');
    expect(document.documentElement.hasAttribute('data-theme')).toBe(false);
    expect(button.getAttribute('aria-label')).toBe('Включить светлую тему');
    expect(button.dataset.themeIcon || button.innerHTML).toContain('svg');

    button.click();
    await Promise.resolve();
    await Promise.resolve();
    expect(theme()).toBe('light');
    expect(document.documentElement.getAttribute('data-theme')).toBe('light');
    expect(button.getAttribute('aria-label')).toBe('Включить тёмную тему');
    expect(sendMessage).toHaveBeenCalledWith({
      action: 'setTheme', data: { theme: 'light' }
    });
  });

  test('сохранённая светлая тема применяется сразу, даже если система тёмная', async () => {
    await createPopup({ storedTheme: 'light', systemDark: true });
    expect(document.documentElement.getAttribute('data-theme')).toBe('light');
    expect(document.getElementById('themeBtn').getAttribute('aria-label'))
      .toBe('Включить тёмную тему');
  });

  test('сохранённая тёмная тема применяется сразу, даже если система светлая', async () => {
    await createPopup({ storedTheme: 'dark', systemDark: false });
    expect(document.documentElement.getAttribute('data-theme')).toBe('dark');
    expect(document.getElementById('themeBtn').getAttribute('aria-label'))
      .toBe('Включить светлую тему');
  });
});
