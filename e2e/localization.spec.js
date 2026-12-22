const { expect, test } = require('./fixtures');

// Интерфейс расширения локализован на русский: проверяем, что в собранном
// расширении Chrome отдаёт тексты из _locales/ru, а не ключи или английские
// строки.
test('попап показывает русские подписи', async ({ openPopup }) => {
  const popup = await openPopup();

  await expect(popup.locator('#addHeaderBtn')).toContainText('Заголовок');
  await expect(popup.locator('#addConditionBtn')).toContainText('Условие');
  await expect(popup.locator('#importBtn')).toContainText('Импорт');
  await expect(popup.locator('#exportBtn')).toContainText('Экспорт');
  await expect(popup.locator('#toggleBtn')).toContainText('Продолжить');
  await expect(popup.locator('#feedbackLink')).toContainText('Обратная связь');
  await expect(popup.locator('.hk-name')).toHaveAttribute('placeholder', 'Имя');
  await expect(popup.locator('.hk-value')).toHaveAttribute('placeholder', 'Значение');

  await popup.locator('#setMenuBtn').click();
  await expect(popup.locator('.hk-menu-head')).toHaveText(['Набор', 'Отображение']);
  await expect(popup.locator('#addSetBtn')).toBeVisible();
  await expect(popup.locator('.hk-toggle-notes')).toContainText('Показывать заметки');
});

test('манифест разрешает __MSG_ и локализует имя расширения', async ({ context, extensionId }) => {
  const page = await context.newPage();
  await page.goto(`chrome-extension://${extensionId}/popup.html`);
  const manifest = await page.evaluate(() => chrome.runtime.getManifest());
  expect(manifest.default_locale).toBe('ru');
  expect(JSON.stringify(manifest)).not.toContain('__MSG_');
  const name = await page.evaluate(() => chrome.i18n.getMessage('extName'));
  expect(name).toBe('HeaderKit');
});
