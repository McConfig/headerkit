/**
 * Worker проверки URL получает условия из попапа и возвращает совпадения.
 */
test('worker проверяет условия, переданные попапом', () => {
  const listeners = [];
  const messages = [];
  globalThis.self = {
    addEventListener(type, handler) {
      if (type === 'message') listeners.push(handler);
    },
    postMessage(message) {
      messages.push(message);
    }
  };
  jest.isolateModules(() => {
    require('../src/ui/popup/worker.js');
  });

  listeners[0]({
    data: {
      runId: 7,
      candidateUrl: 'https://qwe.github.com/',
      conditions: [
        { id: 'c1', expression: '*.github.com', enabled: true }
      ]
    }
  });

  const result = messages.find(message => message.type === 'result');
  expect(result).toEqual({ type: 'result', runId: 7, filterId: 'c1', matches: true });
  expect(messages.at(-1)).toEqual({ type: 'done', runId: 7 });
});


test('worker проверяет все наборы с учётом метода и стороны домена', () => {
  const listeners = [];
  const messages = [];
  globalThis.self = {
    addEventListener(type, handler) {
      if (type === 'message') listeners.push(handler);
    },
    postMessage(message) {
      messages.push(message);
    }
  };
  jest.isolateModules(() => {
    require('../src/ui/popup/worker.js');
  });

  listeners[0]({
    data: {
      runId: 9,
      candidateUrl: 'https://api.example.com/',
      request: {
        method: 'POST',
        resourceType: 'xmlhttprequest',
        initiatorUrl: 'https://other.test/'
      },
      sets: [
        {
          id: 'set-1',
          active: true,
          conditions: [
            {
              id: 'c1',
              expression: '*.example.com',
              methods: ['GET'],
              enabled: true
            },
            {
              id: 'c2',
              expression: '*.example.com',
              methods: ['POST'],
              party: 'third',
              enabled: true
            }
          ]
        }
      ]
    }
  });

  const results = messages.filter(message => message.type === 'result');
  expect(results).toEqual([
    { type: 'result', runId: 9, filterId: 'c1', setId: 'set-1', matches: false },
    { type: 'result', runId: 9, filterId: 'c2', setId: 'set-1', matches: true }
  ]);
  expect(messages.at(-1)).toEqual({ type: 'done', runId: 9 });
});
