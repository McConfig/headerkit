const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const readJson = name => JSON.parse(fs.readFileSync(path.join(root, name), 'utf8'));

test('версия расширения в формате DD.DDD.DD совпадает во всех файлах', () => {
  const version = '01.001.00';
  expect(version).toMatch(/^\d{2}\.\d{3}\.\d{2}$/);
  expect(readJson('package.json').version).toBe(version);
  expect(readJson('package-lock.json').version).toBe(version);
  expect(readJson('package-lock.json').packages[''].version).toBe(version);
  for (const file of ['manifest.dev.json', 'manifest.prod.json']) {
    const manifest = readJson(file);
    // Chrome не принимает ведущие нули в manifest.version, поэтому там
    // числовая версия без них, а исходный формат хранится в version_name.
    expect(manifest.version).toBe('1.1.0');
    expect(manifest.version_name).toBe(version);
  }
});
