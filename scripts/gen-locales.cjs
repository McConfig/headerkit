/**
 * Собирает `_locales/ru/messages.json` из `src/core/messages.ru.js`.
 *
 * Запуск: npm run i18n:gen
 * Проверка расхождений: npm test (тест tests/i18n.test.js)
 *
 * Формат: ESM-модуль читается как текст и разбирается по регулярному
 * выражению, потому что Node не умеет импортировать ESM из CommonJS-скрипта
 * без дополнительных флагов. Все сообщения описаны как `key: { message: '...' }`,
 * этого достаточно.
 */
const { readFileSync, writeFileSync, mkdirSync } = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');

function parseMessages(source) {
  const result = {};
  const entry = /(\w+):\s*\{\s*message:\s*'((?:\\.|[^'\\])*)'\s*\}/g;
  let match;
  while ((match = entry.exec(source))) {
    const [, key, raw] = match;
    result[key] = { message: raw.replace(/\\'/g, "'").replace(/\\\\/g, '\\') };
  }
  return result;
}

function buildMessages() {
  const source = readFileSync(path.join(root, 'src/core/messages.ru.js'), 'utf8');
  return parseMessages(source);
}

function main() {
  const messages = buildMessages();
  const outDir = path.join(root, '_locales/ru');
  mkdirSync(outDir, { recursive: true });
  const outFile = path.join(outDir, 'messages.json');
  writeFileSync(outFile, `${JSON.stringify(messages, null, 2)}\n`);
  console.log(`Записано сообщений: ${Object.keys(messages).length} → ${path.relative(root, outFile)}`);
}

if (require.main === module) main();

module.exports = { buildMessages, parseMessages };
