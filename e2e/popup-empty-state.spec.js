const { configBarrier, expect, test } = require('./fixtures');

test('shows actions only when an effective header exists', async ({ openPopup }) => {
  const popup = await openPopup();
  const toggle = popup.locator('#toggleBtn');
  const exportButton = popup.locator('#exportBtn');
  const importButton = popup.locator('#importBtn');
  const name = popup.locator('.hk-name');
  const checkbox = popup.locator('.hk-toggle');

  await expect(toggle).toBeHidden();
  await expect(exportButton).toBeHidden();
  await expect(importButton).toBeVisible();
  const emptyLayout = await popup.evaluate(() => ({
    popupHeight: document.getElementById('app').getBoundingClientRect().height,
    headerHeight: document.querySelector('.hk-top').getBoundingClientRect().height
  }));

  await name.fill('X-HeaderKit-Test');
  await expect(toggle).toBeVisible();
  await expect(toggle).toContainText('Пауза');
  await expect(exportButton).toBeVisible();
  const populatedLayout = await popup.evaluate(() => ({
    popupHeight: document.getElementById('app').getBoundingClientRect().height,
    headerHeight: document.querySelector('.hk-top').getBoundingClientRect().height
  }));
  expect(populatedLayout).toEqual(emptyLayout);

  await toggle.click();
  await expect(toggle).toContainText('Продолжить');
  await expect(exportButton).toBeVisible();
  let configs = await configBarrier(popup);
  expect(configs[0].enabled).toBe(false);

  await toggle.click();
  await expect(toggle).toContainText('Пауза');
  configs = await configBarrier(popup);
  expect(configs[0].enabled).toBe(true);

  await checkbox.uncheck();
  await expect(toggle).toBeHidden();
  await expect(exportButton).toBeHidden();

  await checkbox.check();
  await expect(toggle).toBeVisible();
  await expect(toggle).toContainText('Пауза');

  await name.fill('');
  await expect(toggle).toBeHidden();
  await expect(exportButton).toBeHidden();

  configs = await configBarrier(popup);
  expect(configs[0].headers[0].name).toBe('');
});
