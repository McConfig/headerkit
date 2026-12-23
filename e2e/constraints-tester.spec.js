const fs = require('node:fs/promises');
const { configBarrier, expect, test } = require('./fixtures');

test('ограничения условия сохраняются в DNR и учитываются тестером URL', async ({ openPopup }) => {
  const popup = await openPopup();
  await popup.locator('.hk-name').fill('X-Dup');
  await popup.locator('.hk-value').fill('first');
  await popup.locator('#addConditionBtn').click();
  const filterInput = popup.locator('.hk-condition-input');
  await filterInput.fill('*.example.com');

  const row = popup.locator('.hk-condition-row');
  await row.locator('.hk-condition-extra-summary').click();
  await row.locator('.hk-method-check[value="POST"]').check();
  await row.locator('.hk-resource-check[value="xmlhttprequest"]').check();
  await row.locator('.hk-condition-party').selectOption('third');
  await row.locator('.hk-condition-excluded').fill('skip.example.com');
  await configBarrier(popup);

  const rules = await popup.evaluate(async () => {
    const list = await chrome.declarativeNetRequest.getDynamicRules();
    return list.filter(rule =>
      (rule.action.requestHeaders || []).some(header =>
        header.header.toLowerCase() === 'x-dup'
      )
    );
  });
  expect(rules).toHaveLength(1);
  expect(rules[0].condition.requestMethods).toEqual(['post']);
  expect(rules[0].condition.resourceTypes).toEqual(['xmlhttprequest']);
  expect(rules[0].condition.domainType).toBe('thirdParty');
  expect(rules[0].condition.excludedRequestDomains).toEqual(['skip.example.com']);

  await popup.locator('#setMenuBtn').click();
  await popup.locator('#addSetBtn').click();
  await popup.locator('#setRenameInput').fill('Второй');
  await popup.locator('#setRenameSave').click();
  await popup.locator('.hk-name').fill('X-Dup');
  await popup.locator('.hk-value').fill('second');
  await configBarrier(popup);

  await popup.locator('.hk-chip').first().click();
  await popup.locator('#conditionsSummary').click();
  await popup.locator('#testUrlBtn').click();
  await popup.locator('#urlTesterInput').fill('https://api.example.com/v1');
  await popup.locator('#urlTesterMethod').selectOption('POST');
  await popup.locator('#urlTesterResourceType').selectOption('xmlhttprequest');
  await popup.locator('#urlTesterInitiator').fill('https://other.test/');
  await popup.locator('#urlTesterRun').click();

  const result = popup.locator('#urlTesterResult');
  await expect(result).toBeVisible();
  await expect(result).toContainText('Срабатывающие наборы');
  await expect(result).toContainText('X-Dup: first');
  await expect(result).toContainText('X-Dup: second');
  await expect(result).toContainText('Конфликты');
  await expect(result).toContainText('X-Dup');
  await expect(result).toContainText('first');
  await expect(result).toContainText('second');

  await popup.locator('#urlTesterMethod').selectOption('GET');
  await expect(result).not.toContainText('X-Dup: first');
  await expect(result).toContainText('X-Dup: second');
  await expect(result).toContainText('Конфликтов нет');

  await popup.locator('#urlTesterMethod').selectOption('POST');
  await popup.locator('#urlTesterInput').fill('https://skip.example.com/v1');
  await popup.locator('#urlTesterRun').click();
  await expect(result).not.toContainText('X-Dup: first');
  await expect(result).toContainText('Конфликтов нет');
});

test('экспортирует все наборы, разрешает конфликт имён и отменяет импорт', async ({ openPopup }) => {
  const popup = await openPopup();
  await popup.locator('#setMenuBtn').click();
  await popup.locator('.hk-rename-set').click();
  await popup.locator('#setRenameInput').fill('Работа');
  await popup.locator('#setRenameSave').click();
  await popup.locator('.hk-name').fill('X-Original');
  await popup.locator('.hk-value').fill('one');
  await configBarrier(popup);

  await popup.locator('#setMenuBtn').click();
  const downloadPromise = popup.waitForEvent('download');
  await popup.locator('.hk-export-all-sets').click();
  const download = await downloadPromise;
  expect(download.suggestedFilename()).toMatch(/^headerkit-all-\d{4}-\d{2}-\d{2}\.json$/);
  const exported = JSON.parse(await fs.readFile(await download.path(), 'utf8'));
  expect(exported.format).toBe('headerkit');
  expect(exported.version).toBe(2);
  expect(exported.sets).toHaveLength(1);

  const incoming = {
    format: 'headerkit',
    version: 2,
    sets: [
      {
        name: 'Работа',
        active: true,
        headers: [{ name: 'X-Imported', value: 'copy', enabled: true }],
        conditions: []
      },
      {
        name: 'Второй',
        active: false,
        headers: [{ name: 'X-Second', value: 'two', enabled: true }],
        conditions: []
      }
    ]
  };
  await popup.locator('#importFile').setInputFiles({
    name: 'headerkit-all-2026-12-23.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(incoming))
  });

  const dialog = popup.locator('.hk-import-conflicts');
  await expect(dialog).toBeVisible();
  await expect(dialog).toContainText('Совпадения имён наборов');
  await dialog.locator('.hk-import-resolution').selectOption('copy');
  await dialog.locator('[data-action="confirm"]').click();
  await expect(popup.locator('#headerStatus')).toHaveText('Импортировано наборов: 2');
  await expect(popup.locator('.hk-chip-name')).toHaveText([
    'Работа',
    'Работа',
    'Второй'
  ]);
  await expect(popup.locator('.hk-name')).toHaveValue('X-Imported');
  await expect(popup.locator('.hk-value')).toHaveValue('copy');
  let sets = await configBarrier(popup);
  expect(sets).toHaveLength(3);
  expect(sets[1].name).toBe('Работа');
  expect(sets[2].name).toBe('Второй');

  await popup.locator('#setMenuBtn').click();
  await popup.locator('.hk-undo-import').click();
  await expect(popup.locator('#headerStatus')).toHaveText('Импорт отменён');
  await expect(popup.locator('.hk-chip-name')).toHaveText(['Работа']);
  await expect(popup.locator('.hk-name')).toHaveValue('X-Original');
  await expect(popup.locator('.hk-value')).toHaveValue('one');
  sets = await configBarrier(popup);
  expect(sets).toHaveLength(1);
});
