const { configBarrier, expect, test } = require('./fixtures');

test('persists a value when the popup is destroyed immediately', async ({ openPopup }) => {
  let popup = await openPopup();
  await popup.locator('.hk-name').fill('X-HeaderKit-Test');
  await popup.locator('.hk-value').fill('old');
  await configBarrier(popup);
  await popup.close();

  popup = await openPopup();
  await expect(popup.locator('.hk-value')).toHaveValue('old');
  await popup.locator('.hk-value').fill('n');
  await popup.locator('.hk-value').fill('new');
  await popup.close();

  popup = await openPopup();
  await expect(popup.locator('.hk-value')).toHaveValue('new');
  const configs = await configBarrier(popup);
  expect(configs[0].headers[0].value).toBe('new');
});

test('persists a checkbox change when the popup is destroyed immediately', async ({ openPopup }) => {
  let popup = await openPopup();
  await popup.locator('.hk-name').fill('X-HeaderKit-Test');
  await popup.locator('.hk-value').fill('value');
  await configBarrier(popup);
  await popup.close();

  popup = await openPopup();
  await popup.locator('.hk-toggle').uncheck();
  await popup.close();

  popup = await openPopup();
  await expect(popup.locator('.hk-toggle')).not.toBeChecked();
  const configs = await configBarrier(popup);
  expect(configs[0].headers[0].enabled).toBe(false);
});
