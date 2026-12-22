/**
 * Доступ к переводам интерфейса.
 *
 * Источник текстов — `src/core/messages.ru.js`. В собранном
 * расширении строки приходят из `_locales/ru/messages.json` через
 * `chrome.i18n.getMessage`. Если API недоступно (юнит-тесты, среда без
 * расширения), используется тот же самый набор сообщений напрямую, поэтому
 * тесты видят реальные тексты, а не ключи.
 */
import { messages } from './messages.ru.js';

function substitutionsList(substitutions) {
  if (substitutions === undefined || substitutions === null) return undefined;
  return Array.isArray(substitutions) ? substitutions.map(String) : [String(substitutions)];
}

function applyFallback(message, substitutions) {
  if (!substitutions) return message;
  return substitutions.reduce(
    (text, value, index) => text.split(`$${index + 1}`).join(value),
    message
  );
}

/**
 * Возвращает локализованную строку по ключу.
 * @param {string} key ключ из messages.ru.js
 * @param {string|number|Array<string|number>} [substitutions] подстановки $1, $2
 * @returns {string}
 */
export function t(key, substitutions) {
  const subs = substitutionsList(substitutions);
  try {
    const localized = globalThis.chrome?.i18n?.getMessage?.(key, subs);
    if (localized) return localized;
  } catch (_) {
    // Нет chrome.i18n — используем встроенный набор сообщений.
  }
  const fallback = messages[key]?.message ?? key;
  return applyFallback(fallback, subs);
}

function setText(node, key) {
  node.textContent = t(key);
}

/**
 * Проставляет переводы статической разметке по атрибутам:
 * `data-i18n`, `data-i18n-placeholder`, `data-i18n-title`,
 * `data-i18n-aria-label`.
 * @param {Document|HTMLElement} [root]
 */
export function applyI18n(root = document) {
  if (!root?.querySelectorAll) return;
  root.querySelectorAll('[data-i18n]').forEach(node => setText(node, node.dataset.i18n));
  root.querySelectorAll('[data-i18n-placeholder]').forEach(node => {
    node.setAttribute('placeholder', t(node.dataset.i18nPlaceholder));
  });
  root.querySelectorAll('[data-i18n-title]').forEach(node => {
    node.setAttribute('title', t(node.dataset.i18nTitle));
  });
  root.querySelectorAll('[data-i18n-aria-label]').forEach(node => {
    node.setAttribute('aria-label', t(node.dataset.i18nAriaLabel));
  });
}

export { messages };
