const fs = require('node:fs/promises');
const { configBarrier, expect, test } = require('./fixtures');

test('экспортирует набор в JSON-файл и импортирует его обратно', async ({ openPopup }) => {
  const popup = await openPopup();
  await popup.locator('#setMenuBtn').click();
  await popup.locator('.hk-rename-set').click();
  await popup.locator('#setRenameInput').fill('Работа');
  await popup.locator('#setRenameSave').click();
  await popup.locator('.hk-name').fill('X-Export');
  await popup.locator('.hk-value').fill('on');
  await popup.locator('#setMenuBtn').click();
  await popup.getByRole('menuitemcheckbox', { name: 'Показывать заметки' }).click();
  await popup.keyboard.press('Escape');
  await popup.locator('.hk-note').fill('локальная заметка');
  await popup.locator('#addConditionBtn').click();
  await popup.locator('.hk-condition-input').fill('*.example.com');
  await configBarrier(popup);

  const downloadPromise = popup.waitForEvent('download');
  await popup.locator('#exportBtn').click();
  const download = await downloadPromise;
  expect(download.suggestedFilename()).toBe('headerkit-Работа.json');
  const filePath = await download.path();
  const exported = JSON.parse(await fs.readFile(filePath, 'utf8'));
  expect(exported).toEqual({
    format: 'headerkit',
    version: 1,
    set: {
      name: 'Работа',
      active: true,
      headers: [{
        name: 'X-Export', value: 'on', note: 'локальная заметка',
        enabled: true, direction: 'request', operation: 'set'
      }],
      conditions: [{ expression: '*.example.com', enabled: true }]
    }
  });

  exported.set.name = 'Импортированный';
  await popup.locator('#importFile').setInputFiles({
    name: 'headerkit-import.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(exported))
  });
  await expect(popup.locator('#headerStatus')).toHaveText('Набор импортирован');
  await expect(popup.locator('.hk-chip-name')).toHaveText(['Работа', 'Импортированный']);
  await expect(popup.locator('.hk-chip.is-active')).toContainText('Импортированный');
  await expect(popup.locator('.hk-name')).toHaveValue('X-Export');
  await expect(popup.locator('.hk-value')).toHaveValue('on');
  await expect(popup.locator('.hk-note')).toHaveValue('локальная заметка');
  await popup.locator('#conditionsSummary').click();
  await expect(popup.locator('.hk-condition-input')).toHaveValue('*.example.com');
  const sets = await configBarrier(popup);
  expect(sets).toHaveLength(2);
  expect(sets[1]).toMatchObject({
    name: 'Импортированный',
    active: true,
    headers: [{ name: 'X-Export', value: 'on', note: 'локальная заметка' }],
    conditions: [{ expression: '*.example.com', enabled: true }]
  });
});

test('показывает ошибку при импорте повреждённого JSON', async ({ openPopup }) => {
  const popup = await openPopup();
  await popup.locator('#importFile').setInputFiles({
    name: 'broken.json',
    mimeType: 'application/json',
    buffer: Buffer.from('{ not json')
  });
  await expect(popup.locator('#headerStatus'))
    .toHaveText('Файл не является корректным JSON');
  await expect(popup.locator('#importBtn')).toContainText('Не удалось импортировать набор');
  const sets = await configBarrier(popup);
  expect(sets).toHaveLength(1);
});
