/**
 * Динамические значения в заголовках: {{uuid}} и {{timestamp}}.
 *
 * DNR хранит статическое значение, поэтому плейсхолдеры заменяются при
 * сборке правил (сохранение набора, включение, старт расширения) и при
 * проверке URL.
 */
const PLACEHOLDER = /{{\s*(uuid|timestamp)\s*}}/;

function fallbackUuid() {
  if (globalThis.crypto?.randomUUID) return globalThis.crypto.randomUUID();
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, character => {
    const random = Math.floor(Math.random() * 16);
    const value = character === 'x' ? random : ((random & 0x3) | 0x8);
    return value.toString(16);
  });
}

export function hasDynamicValue(value) {
  return PLACEHOLDER.test(String(value ?? ''));
}

export function resolveDynamicValue(value, { now = Date.now, uuid = fallbackUuid } = {}) {
  const source = String(value ?? '');
  if (!hasDynamicValue(source)) return source;
  const timestamp = String(Math.floor(now() / 1000));
  return source.replace(/{{\s*(uuid|timestamp)\s*}}/g, (_, key) =>
    key === 'uuid' ? uuid() : timestamp
  );
}
