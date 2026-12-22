/**
 * Проверяет, что источник сообщений и собранный файл локали не разошлись.
 * Если тест падает — запусти `npm run i18n:gen` и закоммить результат.
 */
const { readFileSync } = require('node:fs');
const path = require('node:path');
const { buildMessages } = require('../scripts/gen-locales.cjs');

const root = path.resolve(__dirname, '..');

test('_locales/ru/messages.json совпадает с messages.ru.js', () => {
  const generated = JSON.parse(
    readFileSync(path.join(root, '_locales/ru/messages.json'), 'utf8')
  );
  expect(generated).toEqual(buildMessages());
});

test('в каждой локали есть имя и описание расширения', () => {
  const messages = buildMessages();
  for (const key of ['extName', 'extNameDev', 'extDescription']) {
    expect(messages[key]?.message).toBeTruthy();
  }
});

test('все ключи messages.ru.js имеют непустой текст', () => {
  const messages = buildMessages();
  const empty = Object.entries(messages)
    .filter(([, value]) => !String(value.message || '').trim())
    .map(([key]) => key);
  expect(empty).toEqual([]);
});
