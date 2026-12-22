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
