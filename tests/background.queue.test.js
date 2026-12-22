import { Service } from '../src/background/Service.js';

function deferred() {
  let resolve;
  let reject;
  const promise = new Promise((resolvePromise, rejectPromise) => {
    resolve = resolvePromise;
    reject = rejectPromise;
  });
  return { promise, resolve, reject };
}

function makeConfigService(overrides = {}) {
  return {
    init: jest.fn(async () => {}),
    getSets: jest.fn(() => []),
    addSet: jest.fn(async data => ({ id: 'imported-profile', ...data })),
    importSet: jest.fn(async data => ({ id: 'imported-profile', ...data })),
    updateSet: jest.fn(async (_id, data) => data),
    toggleSet: jest.fn(async (_id, enabled) => ({ enabled })),
    updateNetworkRules: jest.fn(async () => {}),
    assertRequestMatchesSupported: jest.fn(async () => {}),
    selectSet: jest.fn(async id => ({ selectedSetId: id, profiles: [] })),
    loadSets: jest.fn(async () => {}),
    ...overrides
  };
}

afterEach(() => {
  delete global.chrome;
  jest.restoreAllMocks();
});

describe('Service config task queue', () => {
  test('registers message listeners before async storage initialization finishes', async () => {
    const initialization = deferred();
    const configService = makeConfigService({
      init: jest.fn(() => initialization.promise)
    });
    const service = new Service(configService);
    service.setupEventListeners = jest.fn();
    service.updateActionState = jest.fn(async () => {});

    const start = service.init();
    expect(service.setupEventListeners).toHaveBeenCalledTimes(1);

    initialization.resolve();
    await start;
  });

  test('runs tasks strictly in enqueue order', async () => {
    const service = new Service(makeConfigService());
    const releaseFirst = deferred();
    const events = [];

    const first = service.enqueueConfigTask(async () => {
      events.push('first:start');
      await releaseFirst.promise;
      events.push('first:end');
    });
    const second = service.enqueueConfigTask(async () => {
      events.push('second');
    });

    await Promise.resolve();
    expect(events).toEqual(['first:start']);

    releaseFirst.resolve();
    await Promise.all([first, second]);
    expect(events).toEqual(['first:start', 'first:end', 'second']);
  });

  test('continues after one task fails', async () => {
    const service = new Service(makeConfigService());
    const failed = service.enqueueConfigTask(async () => {
      throw new Error('expected failure');
    });
    const next = service.enqueueConfigTask(async () => 'ok');

    await expect(failed).rejects.toThrow('expected failure');
    await expect(next).resolves.toBe('ok');
  });

  test('uses getConfigs as a barrier behind a pending update', async () => {
    const releaseUpdate = deferred();
    const configService = makeConfigService({
      updateSet: jest.fn(async () => {
        await releaseUpdate.promise;
        return { id: 'config_test', enabled: true, headers: [] };
      }),
      getSets: jest.fn(() => [
        { id: 'config_test', enabled: true, headers: [] }
      ])
    });
    const service = new Service(configService);
    service.readyPromise = Promise.resolve();
    service.updateActionState = jest.fn(async () => {});

    const responses = [];
    const update = service.handleMessage({
      action: 'updateSet',
      data: { id: 'config_test', config: { headers: [] } }
    }, {}, response => responses.push(['update', response]));
    const read = service.handleMessage({
      action: 'getConfigs'
    }, {}, response => responses.push(['read', response]));

    await Promise.resolve();
    expect(configService.getSets).not.toHaveBeenCalled();

    releaseUpdate.resolve();
    await Promise.all([update, read]);

    expect(responses.map(([type]) => type)).toEqual(['update', 'read']);
    expect(responses[1][1].data[0].id).toBe('config_test');
  });

  test('importSet persists the set, syncs rules, selects it and reveals notes', async () => {
    const configService = makeConfigService({
      revealImportedComments: jest.fn(async () => {})
    });
    const service = new Service(configService);
    service.updateActionState = jest.fn(async () => {});
    const sendResponse = jest.fn();
    const importedData = {
      name: 'Из JSON',
      active: true,
      headers: [{ name: 'X-Test', value: '1', note: 'заметка' }],
      conditions: [{ expression: '*.example.com', enabled: true }]
    };

    await service.handleMessage({
      action: 'importSet',
      data: importedData
    }, {}, sendResponse);

    expect(configService.importSet).toHaveBeenCalledWith(importedData);
    expect(configService.updateNetworkRules).toHaveBeenCalledTimes(1);
    expect(configService.selectSet).toHaveBeenCalledWith('imported-profile');
    expect(configService.revealImportedComments).toHaveBeenCalledWith(
      expect.objectContaining({ id: 'imported-profile' })
    );
    expect(service.updateActionState).toHaveBeenCalledTimes(1);
    expect(sendResponse).toHaveBeenCalledWith(expect.objectContaining({
      success: true,
      data: expect.objectContaining({
        id: 'imported-profile',
        name: 'Из JSON',
        active: true
      })
    }));
  });

  test('importSet reports storage errors without losing the response channel', async () => {
    const configService = makeConfigService({
      importSet: jest.fn(async () => { throw new Error('storage full'); })
    });
    const service = new Service(configService);
    const sendResponse = jest.fn();
    jest.spyOn(console, 'error').mockImplementation(() => {});

    await service.handleMessage({
      action: 'importSet',
      data: { name: 'Bad', headers: [], conditions: [] }
    }, {}, sendResponse);

    expect(configService.selectSet).not.toHaveBeenCalled();
    expect(sendResponse).toHaveBeenCalledWith({
      success: false,
      error: 'storage full'
    });
  });
});
