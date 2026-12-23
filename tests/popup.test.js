/**
 * @jest-environment jsdom
 */

import {
  findOverridingProfile,
  Popup,
  getPopupUiState,
  hasEffectiveHeaders
} from '../src/ui/popup/App.js';
import { serializeSet } from '../src/core/transfer.js';

function exportedSet(json) {
  return JSON.parse(json).set;
}

function deferred() {
  let resolve;
  let reject;
  const promise = new Promise((resolvePromise, rejectPromise) => {
    resolve = resolvePromise;
    reject = rejectPromise;
  });
  return { promise, resolve, reject };
}

function clone(value) {
  return JSON.parse(JSON.stringify(value));
}

function makeConfig(overrides = {}) {
  return {
    id: 'config_test',
    name: 'Без названия',
    enabled: false,
    headers: [],
    scope: { type: 'all', value: '' },
    createdAt: 1,
    updatedAt: 1,
    ...overrides
  };
}

function renderShell() {
  document.body.innerHTML = `
    <div id="app">
      <div id="setBar">
        <div id="setChips"></div>
        <button id="addSetBtn"></button>
        <button id="setMenuBtn"></button>
        <div id="setRename" hidden>
          <input id="setRenameInput">
          <button id="setRenameSave">Сохранить</button>
        </div>
      </div>
      <button id="toggleBtn" hidden disabled><span>Продолжить</span></button>
      <button id="importBtn"><span>Импорт</span></button>
      <button id="exportBtn" hidden disabled><span>Экспорт</span></button>
      <input id="importFile" type="file" hidden>
      <div id="notice" hidden><span id="noticeText"></span></div>
      <div id="reorderBar" hidden>
        <button id="reorderUndo">Отменить</button><button id="reorderDone">Готово</button>
      </div>
      <span id="headerAnnouncement"></span><p id="headerStatus"></p>
      <div id="headers"></div>
      <section id="conditionsSection" hidden>
        <button id="conditionsSummary"></button>
        <div id="conditionsPanel" hidden>
          <div id="conditions"></div>
          <button id="testUrlBtn"></button>
          <div id="urlTester" hidden>
            <input id="urlTesterInput">
            <button id="urlTesterRun"></button>
            <button id="urlTesterDone"></button>
            <div id="urlTesterResult"></div>
          </div>
        </div>
      </section>
      <button id="addHeaderBtn" disabled>Заголовок</button>
      <button id="addConditionBtn" disabled>Условие</button>
      <a id="feedbackLink" hidden>Обратная связь</a>
      <div id="setMenu" hidden></div>
    </div>
  `;
}

function installChromeMock(initialConfig, options = {}) {
  let persistedConfig = clone(initialConfig);
  let showNotes = options.showNotes === true;
  const storageGet = options.storageGet || jest.fn(async () => ({
    sets: [clone(persistedConfig)]
  }));
  const sendMessage = options.sendMessage || jest.fn(async (message) => {
    switch (message.action) {
    case 'getState':
      return {
        success: true,
        data: {
          sets: [clone(persistedConfig)],
          selectedSetId: persistedConfig.id,
          showNotes
        }
      };
    case 'setShowNotes':
      showNotes = message.data.showNotes;
      return { success: true, data: { showNotes } };
    case 'addSet':
      persistedConfig = makeConfig(message.data);
      return { success: true, data: clone(persistedConfig) };
    case 'updateSet':
      persistedConfig = {
        ...persistedConfig,
        ...clone(message.data.config)
      };
      return { success: true, data: clone(persistedConfig) };
    case 'toggleSet':
      persistedConfig = {
        ...persistedConfig,
        active: message.data.enabled,
        enabled: message.data.enabled
      };
      return { success: true, data: clone(persistedConfig) };
    case 'importSet': {
      const imported = {
        ...makeConfig(message.data),
        id: 'set_imported',
        name: message.data.name || 'Импортированный набор'
      };
      persistedConfig = imported;
      return { success: true, data: clone(imported) };
    }
    default:
      return { success: false, error: `Unexpected action: ${message.action}` };
    }
  });

  global.chrome = {
    storage: {
      local: {
        get: storageGet
      }
    },
    runtime: {
      sendMessage,
      lastError: null
    }
  };

  return {
    sendMessage,
    storageGet,
    getPersistedConfig: () => clone(persistedConfig)
  };
}

async function createApp(config, options) {
  renderShell();
  const chromeMock = installChromeMock(config, options);
  const app = new Popup();
  await app.ready;
  return { app, chromeMock };
}

function updateMessages(sendMessage) {
  return sendMessage.mock.calls
    .map(([message]) => message)
    .filter(message => message.action === 'updateSet');
}

describe('optional Comments and temporary Header ordering', () => {
  const headers = [
    { id: 'first', name: 'X-Test', value: 'first', note: 'Staging' },
    { id: 'second', name: 'x-test', value: 'winner', note: 'Production' }
  ];

  test('keeps the default view simple and preserves hidden comments during ordinary edits', async () => {
    const { app, chromeMock } = await createApp(makeConfig({ enabled: true, headers }));
    expect(document.querySelector('.hk-note')).toBeNull();
    expect(document.querySelector('.hk-header-grip')).toBeNull();
    expect(document.getElementById('reorderBar').hidden).toBe(true);

    document.getElementById('setMenuBtn').click();
    expect(document.querySelector('.hk-toggle-notes').getAttribute('aria-checked')).toBe('false');
    await app.setShowNotes(true);
    expect(document.querySelector('.hk-note').value).toBe('Staging');
    const note = document.querySelector('.hk-note');
    note.value = 'QA environment';
    note.dispatchEvent(new Event('input', { bubbles: true }));
    expect(updateMessages(chromeMock.sendMessage).at(-1).data.config.headers[0].note)
      .toBe('QA environment');
    await app._lastMutationPromise;

    await app.setShowNotes(false);
    const value = document.querySelector('.hk-value');
    value.value = 'changed';
    value.dispatchEvent(new Event('input', { bubbles: true }));
    await app._lastMutationPromise;
    expect(app.currentSet.headers[0].note).toBe('QA environment');
    await app.setShowNotes(true);
    expect(document.querySelector('.hk-note').value).toBe('QA environment');
    expect(exportedSet(serializeSet(app.currentSet))).toEqual({
      name: 'Без названия',
      active: true,
      headers: [
        {
          name: 'X-Test', value: 'changed', note: 'QA environment',
          enabled: true, direction: 'request', operation: 'set'
        },
        {
          name: 'x-test', value: 'winner', note: 'Production',
          enabled: true, direction: 'request', operation: 'set'
        }
      ],
      conditions: []
    });
  });

  test('keeps normalized notes and literal markup intact through edits, hiding, and ordering', async () => {
    const note = 'Staging\r\n\nBackup "><b>QA</b> & 🟢';
    const expected = 'Staging Backup "><b>QA</b> & 🟢';
    const { app, chromeMock } = await createApp(makeConfig({ enabled: true, headers: [
      { ...headers[0], note: note }, headers[1]
    ] }), { showNotes: true });
    expect(document.querySelector('.hk-note').value).toBe(expected);
    expect(document.querySelector('#headers b')).toBeNull();
    const value = document.querySelector('.hk-value');
    value.value = 'changed';
    value.dispatchEvent(new Event('input', { bubbles: true }));
    await app._lastMutationPromise;
    expect(updateMessages(chromeMock.sendMessage).at(-1).data.config.headers[0].note)
      .toBe(expected);
    await app.setShowNotes(false);
    await app.setShowNotes(true);
    expect(document.querySelector('.hk-note').value).toBe(expected);
    await app.startHeaderReorder(app.currentSet.id);
    app.moveHeader('first', 1);
    await app._lastMutationPromise;
    expect(exportedSet(serializeSet(app.currentSet)).headers.map(header => header.note))
      .toEqual(['Production', expected]);
    app.undoHeaderOrder();
    await app._lastMutationPromise;
    expect(document.querySelector('.hk-note').value).toBe(expected);
  });

  test('moves notes with rows and keeps the natural Header order in export', async () => {
    const { app } = await createApp(makeConfig({ enabled: true, headers }), { showNotes: true });
    await app.startHeaderReorder(app.currentSet.id);
    document.querySelector('.hk-header-grip')
      .dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }));
    await app._lastMutationPromise;
    expect(app.currentSet.headers.map(header => header.id)).toEqual(['second', 'first']);
    expect([...document.querySelectorAll('.hk-note')].map(input => input.value))
      .toEqual(['Production', 'Staging']);
    const exported = exportedSet(serializeSet(app.currentSet));
    expect(exported.headers.map(header => [header.name, header.value]))
      .toEqual([['x-test', 'winner'], ['X-Test', 'first']]);
    expect(exported.headers.map(header => header.note)).toEqual(['Production', 'Staging']);
    expect(Object.keys(exported).sort()).toEqual(['active', 'conditions', 'headers', 'name']);
    expect(document.activeElement.closest('.hk-header-row').dataset.headerId).toBe('first');

    document.getElementById('reorderUndo').click();
    await app._lastMutationPromise;
    expect(app.currentSet.headers.map(header => header.id)).toEqual(['first', 'second']);
    expect(document.getElementById('reorderUndo').disabled).toBe(true);
    document.getElementById('reorderDone').click();
    expect(document.getElementById('reorderBar').hidden).toBe(true);
    expect(document.querySelector('.hk-header-grip')).toBeNull();
  });

  test('restores the Comments preference and explains a failed save', async () => {
    const { app, chromeMock } = await createApp(makeConfig({ enabled: true, headers }));
    document.getElementById('setMenuBtn').click();
    chromeMock.sendMessage.mockResolvedValueOnce({ success: false, error: 'storage full' });
    await app.setShowNotes(true);
    expect(app.showNotes).toBe(false);
    expect(document.querySelector('.hk-note')).toBeNull();
    expect(document.querySelector('.hk-condition-error').textContent).toContain('Не удалось сохранить');
  });

  test('a pending profile selection cannot replace a newer Comments preference', async () => {
    const { app, chromeMock } = await createApp(makeConfig({ enabled: true, headers }));
    const pending = deferred();
    chromeMock.sendMessage.mockReturnValueOnce(pending.promise);
    const preference = app.setShowNotes(true);
    app.applySetState({
      sets: [app.currentSet.toJSON()], selectedSetId: app.currentSet.id, showNotes: false
    });
    pending.resolve({ success: true, data: { showNotes: true } });
    await preference;
    expect(app.showNotes).toBe(true);
    expect(app._confirmedShowNotes).toBe(true);
  });

  test('comments and sorting preserve response Header types and operations from stored profiles', async () => {
    const { app } = await createApp(makeConfig({ enabled: true, headers: [
      { id: 'response', type: 'response', operation: 'remove', name: 'X-Response', value: '' },
      { id: 'request', name: 'X-Request', value: 'keep' }
    ] }));
    await app.setShowNotes(true);
    const note = document.querySelector('.hk-note');
    note.value = 'Response debugging';
    note.dispatchEvent(new Event('input', { bubbles: true }));
    await app._lastMutationPromise;
    await app.startHeaderReorder(app.currentSet.id);
    app.moveHeader('response', 1);
    await app._lastMutationPromise;
    expect(app.currentSet.primaryRule.headers.map(action => action.id)).toEqual(['request', 'response']);
    expect(app.currentSet.primaryRule.headers[1]).toEqual(expect.objectContaining({
      id: 'response', direction: 'response', operation: 'remove', note: 'Response debugging'
    }));
  });

  test('restores display order if saving the move fails', async () => {
    const { app, chromeMock } = await createApp(makeConfig({ enabled: true, headers }));
    jest.spyOn(console, 'warn').mockImplementation(() => {});
    await app.startHeaderReorder(app.currentSet.id);
    chromeMock.sendMessage.mockResolvedValueOnce({ success: false, error: 'storage full' });
    app.moveHeader('first', 1);
    await app._lastMutationPromise;
    expect(app.currentSet.headers.map(header => header.id)).toEqual(['first', 'second']);
    expect(document.getElementById('headerStatus').textContent).toContain('Не удалось сохранить порядок');
  });
});

afterEach(() => {
  jest.useRealTimers();
  delete global.chrome;
  delete global.Worker;
  delete navigator.clipboard;
  document.body.innerHTML = '';
  jest.restoreAllMocks();
});

describe('popup state', () => {
  test('requires an enabled row with a valid Header name and value', () => {
    expect(hasEffectiveHeaders([
      { name: 'X-Test', value: '', enabled: true }
    ])).toBe(true);
    expect(hasEffectiveHeaders([
      { name: 'X-Test', value: 'value', enabled: false }
    ])).toBe(false);
    expect(hasEffectiveHeaders([
      { name: '   ', value: 'value', enabled: true }
    ])).toBe(false);
    expect(hasEffectiveHeaders([
      { name: 'Bad Header', value: 'value', enabled: true }
    ])).toBe(false);
    expect(hasEffectiveHeaders([
      { name: 'X-Test', value: 'line\nbreak', enabled: true }
    ])).toBe(false);
  });

  test('derives empty, active, and paused action states without conflating them', () => {
    expect(getPopupUiState(makeConfig())).toEqual({
      hasEffectiveHeaders: false,
      actionsVisible: false,
      enabled: false,
      paused: false
    });
    expect(getPopupUiState(makeConfig({
      enabled: true,
      headers: [{ name: 'X-Test', value: '', enabled: true }]
    }))).toEqual({
      hasEffectiveHeaders: true,
      actionsVisible: true,
      enabled: true,
      paused: false
    });
    expect(getPopupUiState(makeConfig({
      enabled: false,
      headers: [{ name: 'X-Test', value: '', enabled: true }]
    }))).toEqual({
      hasEffectiveHeaders: true,
      actionsVisible: true,
      enabled: false,
      paused: true
    });
  });

  test('finds only confirmed same-header conflicts in later active Profiles', () => {
    const header = {
      name: 'X-Test',
      value: 'first',
      enabled: true,
      type: 'request'
    };
    const first = {
      id: 'first',
      name: 'First',
      active: true,
      headers: [header],
      conditions: [{ expression: '*.example.com', enabled: true }]
    };
    const later = {
      id: 'later',
      name: 'Later',
      active: true,
      headers: [{ ...header, value: 'later' }],
      conditions: [{ expression: 'api.example.com', enabled: true }]
    };

    expect(findOverridingProfile([first, later], first.id, header))
      .toBe(later);

    later.headers[0].value = 'first';
    expect(findOverridingProfile([first, later], first.id, header))
      .toBeNull();
    later.headers[0].value = 'later';

    later.conditions = [{ expression: 'api.other.com', enabled: true }];
    expect(findOverridingProfile([first, later], first.id, header))
      .toBeNull();

    first.conditions = [{ expression: '^https://.*\\.example\\.com/', enabled: true }];
    later.conditions = [{ expression: '^https://api\\.example\\.com/', enabled: true }];
    expect(findOverridingProfile([first, later], first.id, header))
      .toBeNull();

    later.conditions = [{ expression: '^https://.*\\.example\\.com/', enabled: true }];
    expect(findOverridingProfile([first, later], first.id, header))
      .toBe(later);

    later.conditions = [{ expression: 'api.other.com', enabled: false }];
    expect(findOverridingProfile([first, later], first.id, header))
      .toBe(later);

    later.conditions = [{ expression: 'https://', enabled: true }];
    expect(findOverridingProfile([first, later], first.id, header))
      .toBe(later);
  });

  test('keeps controls gated until initialization completes', async () => {
    renderShell();
    const storageResult = deferred();
    installChromeMock(makeConfig(), {
      sendMessage: jest.fn(async (message) => {
        if (message.action === 'getConfigs') {
          await storageResult.promise;
          return { success: true, data: [makeConfig()] };
        }
        throw new Error(`Unexpected action: ${message.action}`);
      })
    });

    const app = new Popup();

    expect(document.getElementById('toggleBtn').hidden).toBe(true);
    expect(document.getElementById('exportBtn').hidden).toBe(true);
    expect(document.getElementById('importBtn').hidden).toBe(false);
    expect(document.getElementById('addHeaderBtn').disabled).toBe(true);

    storageResult.resolve();
    await app.ready;

    expect(document.getElementById('toggleBtn').hidden).toBe(true);
    expect(document.getElementById('exportBtn').hidden).toBe(true);
    expect(document.getElementById('importBtn').hidden).toBe(false);
    expect(document.getElementById('addHeaderBtn').disabled).toBe(false);
  });

  test('mentions other active Profiles only when they can still apply Headers', async () => {
    const { app } = await createApp(makeConfig({
      enabled: false,
      headers: [{ name: 'X-Current', value: '1', enabled: true }]
    }));

    expect(document.getElementById('noticeText').textContent)
      .toBe('Пауза. Заголовки не применяются.');

    app.sets.push({
      id: 'other',
      active: true,
      headers: [{ name: 'X-Other', value: '2', enabled: true }]
    });
    app.updateControlsUI();
    expect(document.getElementById('noticeText').textContent)
      .toBe('Пауза. Другие профили остаются активны: 1.');

    app.sets.push({
      id: 'empty',
      active: true,
      headers: [{ name: '', value: '', enabled: true }]
    });
    app.updateControlsUI();
    expect(document.getElementById('noticeText').textContent)
      .toBe('Пауза. Другие профили остаются активны: 1.');

    app.sets[1].active = false;
    app.updateControlsUI();
    expect(document.getElementById('noticeText').textContent)
      .toBe('Пауза. Заголовки не применяются.');
  });
});

describe('popup persistence', () => {
  test('exports the current set to JSON and shows feedback inside the button', async () => {
    const createObjectURL = jest.fn(() => 'blob:test');
    const revokeObjectURL = jest.fn();
    const originalCreate = URL.createObjectURL;
    const originalRevoke = URL.revokeObjectURL;
    URL.createObjectURL = createObjectURL;
    URL.revokeObjectURL = revokeObjectURL;
    const click = jest.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
    try {
      const { app } = await createApp(makeConfig({
        name: 'Работа',
        enabled: true,
        headers: [{ name: 'X-Test', value: 'value', enabled: true, type: 'request' }]
      }));

      document.getElementById('exportBtn').click();

      expect(createObjectURL).toHaveBeenCalledTimes(1);
      expect(click).toHaveBeenCalledTimes(1);
      expect(document.getElementById('exportBtn').textContent).toContain('Файл сохранён');
      expect(document.getElementById('headerStatus').textContent).toBe('Файл сохранён');
      const blob = createObjectURL.mock.calls[0][0];
      expect(blob.type).toBe('application/json');
      expect(app.currentSet.name).toBe('Работа');
    } finally {
      URL.createObjectURL = originalCreate;
      URL.revokeObjectURL = originalRevoke;
    }
  });

  test('imports a set from JSON and selects it', async () => {
    const { app } = await createApp(makeConfig({ enabled: true, headers: [] }));
    const json = serializeSet(makeConfig({
      name: 'Из файла',
      enabled: true,
      headers: [{ name: 'X-From-File', value: 'yes', enabled: true, type: 'request' }],
      conditions: [{ expression: '*.example.com', enabled: true }]
    }));

    const imported = await app.importSetText(json);

    expect(imported.name).toBe('Из файла');
    expect(app.currentSet.name).toBe('Из файла');
    expect(app.currentSet.headers[0].name).toBe('X-From-File');
    expect(app.currentSet.conditions[0].expression).toBe('*.example.com');
    expect(document.querySelectorAll('.hk-chip')).toHaveLength(1);
  });

  test('shows a readable error when an imported file is invalid', async () => {
    const { app } = await createApp(makeConfig({ enabled: true, headers: [] }));
    jest.spyOn(console, 'warn').mockImplementation(() => {});

    await expect(app.importSetText('{ not json')).rejects.toThrow('Файл не является корректным JSON');
  });

  test('treats a blank Filter as all requests and exports empty conditions', async () => {
    const { app } = await createApp(makeConfig({
      enabled: true,
      headers: [{ name: 'X-Test', value: 'value', enabled: true, type: 'request' }],
      conditions: [{ expression: '', enabled: true }]
    }));
    app.currentTabUrl = 'https://staging.example.com/dashboard';
    app.renderConditions();

    expect(document.getElementById('conditionsSummary').textContent)
      .toContain('Все запросы');
    expect(document.getElementById('conditionsSummary').textContent)
      .toContain('Действует на этой вкладке');
    expect(exportedSet(serializeSet(app.currentSet))).toEqual({
      name: 'Без названия',
      active: true,
      headers: [{
        name: 'X-Test', value: 'value', note: '',
        enabled: true, direction: 'request', operation: 'set'
      }],
      conditions: []
    });
  });

  test('exports Header fields, notes and Filter state in readable JSON', async () => {
    const { app } = await createApp(makeConfig({
      name: 'Набор 1',
      enabled: true,
      headers: [
        { name: 'x-hk-env', value: 'local-test', enabled: true },
        { name: 'x-hk-param', value: 'true', enabled: false, direction: 'response',
          operation: 'remove', note: 'только для ответа' }
      ],
      conditions: [
        { expression: 'www.google.com.hk', enabled: true },
        { expression: '*.headerkit.com', enabled: false }
      ]
    }));

    const exported = exportedSet(serializeSet(app.currentSet));
    expect(exported).toEqual({
      name: 'Набор 1',
      active: true,
      headers: [
        {
          name: 'x-hk-env', value: 'local-test', note: '',
          enabled: true, direction: 'request', operation: 'set'
        },
        {
          name: 'x-hk-param', value: 'true', note: 'только для ответа',
          enabled: false, direction: 'response', operation: 'remove'
        }
      ],
      conditions: [
        { expression: 'www.google.com.hk', enabled: true },
        { expression: '*.headerkit.com', enabled: false }
      ]
    });
  });

  test('keeps an invalid Header draft visible but excludes it from export', async () => {
    const { app } = await createApp(makeConfig({
      name: 'Drafts',
      enabled: true,
      headers: [
        { name: 'Bad Header', value: 'draft', enabled: true },
        { name: 'X-Test', value: 'valid', enabled: true }
      ]
    }));

    const invalidInput = document.querySelector('.hk-name');
    expect(invalidInput.value).toBe('Bad Header');
    expect(invalidInput.getAttribute('aria-invalid')).toBe('true');
    expect(exportedSet(serializeSet(app.currentSet)).headers.map(header => header.name))
      .toEqual(['X-Test']);
  });

  test('keeps a new Filter focused, hides suggestions, and saves typed content', async () => {
    const { app, chromeMock } = await createApp(makeConfig({
      enabled: true,
      headers: [{ name: 'X-Test', value: 'value', enabled: true, type: 'request' }]
    }));
    app.currentTabUrl = 'https://staging.example.com/dashboard';
    app.currentTabHost = 'staging.example.com';
    app.currentTabRoot = 'example.com';
    chromeMock.sendMessage.mockClear();

    document.getElementById('addConditionBtn').click();
    await new Promise(resolve => setTimeout(resolve, 0));
    const input = document.querySelector('.hk-condition-input');
    expect(input).toBe(document.activeElement);
    expect(document.querySelector('.hk-suggestions').hidden).toBe(false);

    const outside = document.getElementById('addHeaderBtn');
    outside.dispatchEvent(new Event('pointerdown', { bubbles: true }));
    outside.focus();
    expect(document.querySelector('.hk-suggestions').hidden).toBe(true);

    input.focus();
    expect(document.querySelector('.hk-suggestions').hidden).toBe(false);

    document.getElementById('conditionsSummary').click();
    document.getElementById('addConditionBtn').click();
    await new Promise(resolve => setTimeout(resolve, 0));
    const suggestionPanels = [...document.querySelectorAll('.hk-suggestions')];
    expect(suggestionPanels).toHaveLength(2);
    expect(suggestionPanels.filter(panel => !panel.hidden)).toHaveLength(1);

    const focusedInput = document.activeElement;
    expect(focusedInput).toBe(document.querySelectorAll('.hk-condition-input')[1]);
    focusedInput.value = 'api.example.com';
    focusedInput.dispatchEvent(new Event('input', { bubbles: true }));

    expect(focusedInput).toBe(document.activeElement);
    expect(suggestionPanels[1].hidden).toBe(true);
    const messages = updateMessages(chromeMock.sendMessage);
    expect(messages.at(-1).data.config.conditions[1].expression)
      .toBe('api.example.com');

    focusedInput.value = 'https://';
    focusedInput.dispatchEvent(new Event('input', { bubbles: true }));
    expect(focusedInput.getAttribute('aria-invalid')).toBe('true');
    const error = focusedInput.closest('.hk-condition-row')
      .querySelector('.hk-condition-error');
    expect(error.hidden).toBe(false);
    expect(error.textContent).toContain('корректный HTTP(S) URL');

    focusedInput.value = '';
    focusedInput.dispatchEvent(new Event('input', { bubbles: true }));
    expect(focusedInput.getAttribute('aria-invalid')).toBe('false');
    expect(error.hidden).toBe(true);
  });

  test('shows a short inline reason for a risky regex without interrupting input', async () => {
    await createApp(makeConfig({
      enabled: true,
      headers: [{ name: 'X-Test', value: 'value', enabled: true, type: 'request' }],
      conditions: [{ expression: 'api.example.com', enabled: true }]
    }));
    document.getElementById('conditionsSummary').click();

    const input = document.querySelector('.hk-condition-input');
    input.focus();
    input.value = '/^(a+)+$/';
    input.dispatchEvent(new Event('input', { bubbles: true }));

    const error = input.closest('.hk-condition-row')
      .querySelector('.hk-condition-error');
    expect(input).toBe(document.activeElement);
    expect(input.getAttribute('aria-invalid')).toBe('true');
    expect(error.hidden).toBe(false);
    expect(error.textContent).toBe('Регулярное выражение содержит повторяющуюся вложенную конструкцию');
  });

  test('restores invalid draft highlighting after Filters are reopened', async () => {
    const expression = '^([a-zA-Z0-9])(([\\-.]|[_]+)?([a-zA-Z0-9]+))*'
      + '(@){1}[a-z0-9]+[.]{1}(([a-z]{2,3})|([a-z]{2,3}[.]{1}[a-z]{2,3}))$';
    await createApp(makeConfig({
      enabled: true,
      headers: [{ name: 'X-Test', value: 'value', enabled: true, type: 'request' }],
      conditions: [{ expression, enabled: true }]
    }));

    document.getElementById('conditionsSummary').click();
    let input = document.querySelector('.hk-condition-input');
    let error = document.querySelector('.hk-condition-error');
    expect(document.getElementById('conditionsSummary').textContent)
      .toContain('Все запросы');
    expect(document.getElementById('conditionsSummary').textContent)
      .toContain('Действует на этой вкладке');
    expect(input.getAttribute('aria-invalid')).toBe('true');
    expect(error.textContent).toBe('Регулярное выражение содержит повторяющуюся вложенную конструкцию');

    document.getElementById('conditionsSummary').click();
    document.getElementById('conditionsSummary').click();
    input = document.querySelector('.hk-condition-input');
    error = document.querySelector('.hk-condition-error');
    expect(input.getAttribute('aria-invalid')).toBe('true');
    expect(error.hidden).toBe(false);
  });

  test('excludes invalid drafts from the Applies to summary', async () => {
    const { app } = await createApp(makeConfig({
      enabled: true,
      headers: [{ name: 'X-Test', value: 'value', enabled: true, type: 'request' }],
      conditions: [
        { expression: '/^(a+)+$/', enabled: true },
        { expression: 'api.example.com', enabled: true }
      ]
    }));

    const summary = document.getElementById('conditionsSummary').textContent;
    expect(summary).toContain('api.example.com');
    expect(summary).not.toContain('/^(a+)+$/');
    expect(summary).not.toContain('+1');
    expect(exportedSet(serializeSet(app.currentSet)).conditions)
      .toEqual([{ expression: 'api.example.com', enabled: true }]);
  });

  test('shows and tests Все запросы when every valid Filter is disabled', async () => {
    const { app } = await createApp(makeConfig({
      enabled: true,
      headers: [{ name: 'X-Test', value: 'value', enabled: true, type: 'request' }],
      conditions: [{ expression: '*.headerkit.com', enabled: false }]
    }));
    app.currentTabUrl = 'https://headerkit.com/';
    app.renderConditions();

    const summary = document.getElementById('conditionsSummary').textContent;
    expect(summary).toContain('Все запросы');
    expect(summary).toContain('Действует на этой вкладке');

    document.getElementById('conditionsSummary').click();
    document.getElementById('testUrlBtn').click();
    const testerInput = document.getElementById('urlTesterInput');
    testerInput.value = 'https://unrelated.example.com/';
    testerInput.dispatchEvent(new Event('input', { bubbles: true }));
    document.getElementById('urlTesterRun').click();

    const testerResult = document.getElementById('urlTesterResult');
    expect(testerResult.textContent)
      .toContain('Совпадает со всеми запросами — активных фильтров нет');
    expect(testerResult.textContent).toContain('Срабатывающие наборы');
    expect(testerResult.textContent).toContain('X-Test: value');
  });

  test('disables Add filter at the per-Profile limit', async () => {
    await createApp(makeConfig({
      enabled: true,
      headers: [{ name: 'X-Test', value: 'value', enabled: true, type: 'request' }],
      conditions: Array.from({ length: 100 }, (_, index) => ({
        expression: `api-${index}.example.com`,
        enabled: true
      }))
    }));

    expect(document.getElementById('addConditionBtn').disabled).toBe(true);
    expect(document.getElementById('addConditionBtn').title)
      .toContain('100 условий');
  });

  test('tests a domain without requiring an http(s) prefix', async () => {
    const { app } = await createApp(makeConfig({
      enabled: true,
      headers: [{ name: 'X-Test', value: 'value', enabled: true, type: 'request' }]
    }));
    app.currentTabUrl = 'https://staging.example.com/dashboard';
    app.currentTabHost = 'staging.example.com';
    app.currentTabRoot = 'example.com';

    document.getElementById('addConditionBtn').click();
    await new Promise(resolve => setTimeout(resolve, 0));
    const input = document.querySelector('.hk-condition-input');
    input.value = 'api.example.com';
    input.dispatchEvent(new Event('input', { bubbles: true }));

    document.getElementById('testUrlBtn').click();
    const testerInput = document.getElementById('urlTesterInput');
    testerInput.value = 'api.example.com';
    testerInput.dispatchEvent(new Event('input', { bubbles: true }));
    document.getElementById('urlTesterRun').click();

    expect(testerInput.getAttribute('aria-invalid')).toBe('false');
    expect(document.getElementById('urlTesterResult').textContent)
      .toContain('Совпадает по 1 правилу');
  });

  test('never evaluates a user Regex on the Popup thread when Worker is unavailable', async () => {
    const { app } = await createApp(makeConfig({
      enabled: true,
      headers: [{ name: 'X-Test', value: 'value', enabled: true, type: 'request' }],
      conditions: [{ expression: '^https://api\\.example\\.com/', enabled: true }]
    }));
    app.currentTabUrl = 'https://api.example.com/users';
    app.renderConditions();

    expect(document.getElementById('conditionsSummary').textContent)
      .toContain('Действует по регулярному выражению');

    document.getElementById('conditionsSummary').click();
    document.getElementById('testUrlBtn').click();
    const testerInput = document.getElementById('urlTesterInput');
    testerInput.value = 'https://api.example.com/users';
    testerInput.dispatchEvent(new Event('input', { bubbles: true }));
    document.getElementById('urlTesterRun').click();

    expect(document.getElementById('urlTesterResult').textContent)
      .toBe('Проверка регулярного выражения недоступна');
  });

  test('terminates an over-budget Filter test and marks only that Filter invalid', async () => {
    jest.useFakeTimers();
    const workers = [];
    class HangingWorker {
      constructor() {
        this.terminate = jest.fn();
        workers.push(this);
      }

      postMessage(message) {
        this.onmessage({
          data: {
            type: 'started',
            runId: message.runId,
            filterId: message.sets[0].conditions[0].id,
            setId: message.sets[0].id
          }
        });
      }
    }
    global.Worker = HangingWorker;

    const { chromeMock } = await createApp(makeConfig({
      enabled: true,
      headers: [{ name: 'X-Test', value: 'value', enabled: true, type: 'request' }],
      conditions: [{ expression: '^https://api\\.example\\.com/', enabled: true }]
    }));
    chromeMock.sendMessage.mockClear();
    global.chrome.runtime.getURL = jest.fn(() => 'filter-match-worker.js');

    document.getElementById('conditionsSummary').click();
    document.getElementById('testUrlBtn').click();
    const testerInput = document.getElementById('urlTesterInput');
    testerInput.value = 'https://api.example.com/users';
    testerInput.dispatchEvent(new Event('input', { bubbles: true }));
    document.getElementById('urlTesterRun').click();

    jest.advanceTimersByTime(101);

    expect(workers[0].terminate).toHaveBeenCalled();
    const filterInput = document.querySelector('.hk-condition-input');
    const error = document.querySelector('.hk-condition-error');
    expect(filterInput.getAttribute('aria-invalid')).toBe('true');
    expect(error.textContent).toBe('Фильтр слишком сложный для безопасной проверки');
    expect(document.getElementById('urlTesterResult').textContent)
      .toBe('Фильтр слишком сложный для безопасной проверки');

    const messages = updateMessages(chromeMock.sendMessage);
    expect(messages.at(-1).data.config.conditions[0].runtimeValidationReason)
      .toBe('Фильтр слишком сложный для безопасной проверки');
  });

  test('shows suggestions when an existing Filter is cleared', async () => {
    const { app } = await createApp(makeConfig({
      enabled: true,
      headers: [{ name: 'X-Test', value: 'value', enabled: true, type: 'request' }],
      conditions: [{ expression: 'api.example.com', enabled: true }]
    }));
    app.currentTabUrl = 'https://staging.example.com/dashboard';
    app.currentTabHost = 'staging.example.com';
    app.currentTabRoot = 'example.com';
    app.conditionsOpen = true;
    app.renderConditions();

    const input = document.querySelector('.hk-condition-input');
    expect(document.querySelector('.hk-suggestions').hidden).toBe(true);

    input.focus();
    input.value = '';
    input.dispatchEvent(new Event('input', { bubbles: true }));

    expect(input.getAttribute('aria-invalid')).toBe('false');
    expect(document.querySelector('.hk-suggestions').hidden).toBe(false);
  });

  test('sends text edits immediately without waiting for a timer', async () => {
    const { chromeMock } = await createApp(makeConfig({
      enabled: true,
      headers: [{ name: 'X-Test', value: 'old', enabled: true, type: 'request' }]
    }));
    chromeMock.sendMessage.mockClear();

    const valueInput = document.querySelector('.hk-value');
    valueInput.value = 'new';
    valueInput.dispatchEvent(new Event('input', { bubbles: true }));

    const messages = updateMessages(chromeMock.sendMessage);
    expect(messages).toHaveLength(1);
    expect(messages[0].data.config.headers[0].value).toBe('new');
  });

  test('sends one immediate save for a checkbox change', async () => {
    const { chromeMock } = await createApp(makeConfig({
      enabled: true,
      headers: [{ name: 'X-Test', value: 'value', enabled: true, type: 'request' }]
    }));
    chromeMock.sendMessage.mockClear();

    const checkbox = document.querySelector('.hk-toggle');
    checkbox.checked = false;
    checkbox.dispatchEvent(new Event('input', { bubbles: true }));
    checkbox.dispatchEvent(new Event('change', { bubbles: true }));

    const messages = updateMessages(chromeMock.sendMessage);
    expect(messages).toHaveLength(1);
    expect(messages[0].data.config.headers[0].enabled).toBe(false);
  });

  test('sends immutable snapshots for rapid edits', async () => {
    const pending = [];
    const sendMessage = jest.fn((message) => {
      if (message.action !== 'updateSet') {
        return Promise.resolve({ success: true, data: [makeConfig()] });
      }
      const result = deferred();
      pending.push(result);
      return result.promise;
    });
    await createApp(makeConfig({
      enabled: true,
      headers: [{ name: 'X-Test', value: 'old', enabled: true, type: 'request' }]
    }), { sendMessage });
    sendMessage.mockClear();

    const valueInput = document.querySelector('.hk-value');
    valueInput.value = 'n';
    valueInput.dispatchEvent(new Event('input', { bubbles: true }));
    valueInput.value = 'new';
    valueInput.dispatchEvent(new Event('input', { bubbles: true }));

    const messages = updateMessages(sendMessage);
    expect(messages).toHaveLength(2);
    expect(messages[0].data.config.headers[0].value).toBe('n');
    expect(messages[1].data.config.headers[0].value).toBe('new');

    pending.forEach((item, index) => item.resolve({
      success: true,
      data: makeConfig({
        enabled: true,
        headers: messages[index].data.config.headers
      })
    }));
  });

  test('ignores a stale response that arrives after the latest edit', async () => {
    const pending = [];
    const sendMessage = jest.fn((message) => {
      if (message.action === 'getState') {
        return Promise.resolve({ success: false });
      }
      if (message.action === 'getConfigs') {
        return Promise.resolve({
          success: true,
          data: [makeConfig({
            enabled: true,
            headers: [{ name: 'X-Test', value: 'old', enabled: true, type: 'request' }]
          })]
        });
      }
      const result = deferred();
      pending.push({ result, message });
      return result.promise;
    });
    const { app } = await createApp(makeConfig(), { sendMessage });
    sendMessage.mockClear();

    const valueInput = document.querySelector('.hk-value');
    valueInput.value = 'n';
    valueInput.dispatchEvent(new Event('input', { bubbles: true }));
    valueInput.value = 'new';
    valueInput.dispatchEvent(new Event('input', { bubbles: true }));

    pending[1].result.resolve({
      success: true,
      data: makeConfig({
        enabled: true,
        headers: pending[1].message.data.config.headers
      })
    });
    await Promise.resolve();
    pending[0].result.resolve({
      success: true,
      data: makeConfig({
        enabled: false,
        headers: pending[0].message.data.config.headers
      })
    });
    await Promise.resolve();
    await app._lastMutationPromise;

    expect(document.querySelector('.hk-value').value).toBe('new');
    expect(app.currentSet.headers[0].value).toBe('new');
    expect(app.currentSet.enabled).toBe(true);
  });

  test('does not let a pending save response undo an immediate Pause', async () => {
    const initialConfig = makeConfig({
      enabled: true,
      headers: [{ name: 'X-Test', value: 'old', enabled: true, type: 'request' }]
    });
    const saveResult = deferred();
    const toggleResult = deferred();
    const sendMessage = jest.fn((message) => {
      if (message.action === 'getConfigs') {
        return Promise.resolve({ success: true, data: [clone(initialConfig)] });
      }
      if (message.action === 'updateSet') return saveResult.promise;
      if (message.action === 'toggleSet') return toggleResult.promise;
      throw new Error(`Unexpected action: ${message.action}`);
    });
    const { app } = await createApp(initialConfig, { sendMessage });
    sendMessage.mockClear();

    const valueInput = document.querySelector('.hk-value');
    valueInput.value = 'new';
    valueInput.dispatchEvent(new Event('input', { bubbles: true }));
    const savePromise = app._lastMutationPromise;

    const toggleButton = document.getElementById('toggleBtn');
    toggleButton.click();
    const togglePromise = app._lastMutationPromise;

    expect(updateMessages(sendMessage)).toHaveLength(1);
    expect(sendMessage.mock.calls.map(([message]) => message.action)).toEqual([
      'updateSet',
      'toggleSet'
    ]);
    expect(sendMessage.mock.calls[1][0].data.enabled).toBe(false);
    expect(app.currentSet.enabled).toBe(false);
    expect(toggleButton.getAttribute('data-enabled')).toBe('false');
    expect(toggleButton.textContent).toContain('Продолжить');

    // An older save can finish before the queued toggle. Its response must not
    // restore the previous enabled state in this popup.
    saveResult.resolve({
      success: true,
      data: makeConfig({
        enabled: true,
        headers: [{ name: 'X-Test', value: 'new', enabled: true, type: 'request' }]
      })
    });
    await savePromise;

    expect(app.currentSet.enabled).toBe(false);
    expect(toggleButton.getAttribute('data-enabled')).toBe('false');
    expect(toggleButton.textContent).toContain('Продолжить');

    toggleResult.resolve({
      success: true,
      data: makeConfig({
        enabled: false,
        headers: [{ name: 'X-Test', value: 'new', enabled: true, type: 'request' }]
      })
    });
    await togglePromise;

    expect(app.currentSet.enabled).toBe(false);
    expect(toggleButton.getAttribute('data-enabled')).toBe('false');
    expect(toggleButton.textContent).toContain('Продолжить');
  });
});
