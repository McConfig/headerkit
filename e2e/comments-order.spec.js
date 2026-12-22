const http = require('node:http');
const { configBarrier, expect, test } = require('./fixtures');

let echoServer;
let echoOrigin;

test.beforeAll(async () => {
  echoServer = http.createServer((request, response) => {
    response.writeHead(200, {
      'Cache-Control': 'no-store',
      'Connection': 'close',
      'Content-Type': 'application/json'
    });
    response.end(JSON.stringify(request.headers));
  });
  await new Promise((resolve, reject) => {
    echoServer.once('error', reject);
    echoServer.listen(0, '127.0.0.1', resolve);
  });
  echoOrigin = `http://127.0.0.1:${echoServer.address().port}`;
});

test.afterAll(async () => {
  if (!echoServer) return;
  await new Promise((resolve, reject) => {
    echoServer.close(error => error ? reject(error) : resolve());
  });
});

async function toggleComments(popup) {
  await popup.locator('#setMenuBtn').click();
  await popup.getByRole('menuitemcheckbox', { name: 'Показывать заметки' }).click();
  await popup.keyboard.press('Escape');
}

async function enterReorder(popup) {
  await popup.locator('#setMenuBtn').click();
  await popup.locator('.hk-reorder-set').click();
  await expect(popup.locator('#reorderBar')).toBeVisible();
}

test('persists comments on immediate close, keeps the display preference across sets, and preserves hidden notes', async ({ openPopup }) => {
  let popup = await openPopup();
  await expect(popup.locator('.hk-note')).toHaveCount(0);
  await expect(popup.locator('.hk-header-grip')).toHaveCount(0);
  await popup.locator('.hk-name').fill('X-Environment');
  await popup.locator('.hk-value').fill('staging');
  await toggleComments(popup);
  await popup.locator('.hk-note').fill('Staging server');
  await popup.close();

  popup = await openPopup();
  await expect(popup.locator('.hk-note')).toHaveValue('Staging server');
  await popup.locator('#setMenuBtn').click();
  await popup.locator('#addSetBtn').click();
  await popup.locator('#setRenameInput').fill('QA');
  await popup.locator('#setRenameSave').click();
  await expect(popup.locator('.hk-note')).toHaveValue('');
  await toggleComments(popup);
  await expect(popup.locator('.hk-note')).toHaveCount(0);

  await popup.locator('#setMenuBtn').click();
  await popup.locator('.hk-chip').first().click();
  await expect(popup.locator('.hk-note')).toHaveCount(0);
  await popup.locator('.hk-value').fill('new-staging');
  await configBarrier(popup);
  await toggleComments(popup);
  await expect(popup.locator('.hk-note')).toHaveValue('Staging server');
});

test('imported multiline notes stay normalized through edits, ordering, export and reopening', async ({ openPopup }) => {
  let popup = await openPopup();
  const payload = {
    format: 'headerkit',
    version: 1,
    set: {
      name: 'Servers',
      active: true,
      headers: [
        {
          name: 'X-Environment', value: 'staging',
          note: 'Staging\r\n\r\nBackup "><b>QA</b> & 🟢',
          enabled: true, direction: 'request', operation: 'set'
        },
        {
          name: 'X-Backup', value: 'backup', note: 'Fallback',
          enabled: true, direction: 'request', operation: 'set'
        }
      ],
      conditions: []
    }
  };
  const expected = 'Staging Backup "><b>QA</b> & 🟢';
  await popup.locator('#importFile').setInputFiles({
    name: 'servers.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(payload))
  });
  await expect(popup.locator('#headerStatus')).toHaveText('Набор импортирован');
  expect((await configBarrier(popup))[0].headers[0].note).toBe(expected);
  await popup.reload();
  await expect(popup.locator('.hk-note').first()).toHaveValue(expected);
  await expect(popup.locator('#headers b')).toHaveCount(0);
  await popup.locator('.hk-value').first().fill('production');
  expect((await configBarrier(popup))[0].headers[0].note).toBe(expected);

  await enterReorder(popup);
  await popup.locator('.hk-header-grip').first().press('ArrowDown');
  await configBarrier(popup);
  await expect(popup.locator('.hk-note').last()).toHaveValue(expected);
  await popup.locator('#reorderUndo').click();
  await configBarrier(popup);
  await expect(popup.locator('.hk-note').first()).toHaveValue(expected);
  await popup.locator('#reorderDone').click();
  await toggleComments(popup);
  const downloadPromise = popup.waitForEvent('download');
  await popup.locator('#exportBtn').click();
  const download = await downloadPromise;
  expect(download.suggestedFilename()).toBe('headerkit-Servers.json');
  const exported = JSON.parse(await require('node:fs/promises').readFile(await download.path(), 'utf8'));
  expect(exported).toEqual({
    format: 'headerkit',
    version: 1,
    set: {
      name: 'Servers',
      active: true,
      headers: [
        {
          name: 'X-Environment', value: 'production', note: expected,
          enabled: true, direction: 'request', operation: 'set'
        },
        {
          name: 'X-Backup', value: 'backup', note: 'Fallback',
          enabled: true, direction: 'request', operation: 'set'
        }
      ],
      conditions: []
    }
  });
  await expect(popup.locator('#exportBtn')).toContainText('Файл сохранён');
  await configBarrier(popup);
  await popup.close();
  popup = await openPopup();
  await expect(popup.locator('.hk-note')).toHaveCount(0);
  await toggleComments(popup);
  await expect(popup.locator('.hk-note').first()).toHaveValue(expected);
});

test('keyboard and pointer ordering move whole rows and the last enabled duplicate still wins', async ({ context, openPopup }, testInfo) => {
  let popup = await openPopup();
  await popup.setViewportSize({ width: 480, height: 600 });
  await popup.locator('.hk-name').fill('X-Order-Test');
  await popup.locator('.hk-value').fill('first');
  await popup.locator('#addHeaderBtn').click();
  await popup.locator('.hk-name').last().fill('x-order-test');
  await popup.locator('.hk-value').last().fill('winner');
  await toggleComments(popup);
  await popup.locator('.hk-note').first().fill('First server');
  await popup.locator('.hk-note').last().fill('Second server');
  await configBarrier(popup);
  await popup.locator('#setMenuBtn').click();
  await popup.screenshot({ path: testInfo.outputPath('comments-menu.png') });
  await popup.locator('#setMenuBtn').click();

  const requestPage = await context.newPage();
  const requestValue = async () => {
    const response = await requestPage.goto(`${echoOrigin}/echo?nonce=${Date.now()}`);
    return (await response.json())['x-order-test'];
  };
  expect(await requestValue()).toBe('winner');

  await enterReorder(popup);
  await popup.screenshot({ path: testInfo.outputPath('reorder-mode.png') });
  await popup.locator('.hk-header-grip').first().press('ArrowDown');
  await expect(popup.locator('.hk-value').first()).toHaveValue('winner');
  await expect(popup.locator('.hk-note').first()).toHaveValue('Second server');
  await configBarrier(popup);
  expect(await requestValue()).toBe('first');

  await popup.locator('#reorderUndo').click();
  await expect(popup.locator('.hk-value').first()).toHaveValue('first');
  await configBarrier(popup);
  expect(await requestValue()).toBe('winner');
  const handle = await popup.locator('.hk-header-grip').first().boundingBox();
  const last = await popup.locator('.hk-header-row').last().boundingBox();
  await popup.mouse.move(handle.x + handle.width / 2, handle.y + handle.height / 2);
  await popup.mouse.down();
  await popup.mouse.move(handle.x + handle.width / 2, last.y + last.height - 2, { steps: 8 });
  await expect(popup.locator('.hk-drag-ghost')).toBeVisible();
  await popup.mouse.up();
  await expect(popup.locator('.hk-drag-ghost')).toHaveCount(0);
  await expect(popup.locator('.hk-value').first()).toHaveValue('winner');
  await configBarrier(popup);
  expect(await requestValue()).toBe('first');

  await popup.locator('#reorderDone').click();
  await expect(popup.locator('.hk-header-grip')).toHaveCount(0);
  await popup.close();
  popup = await openPopup();
  await expect(popup.locator('#reorderBar')).toBeHidden();
  await expect(popup.locator('.hk-value').first()).toHaveValue('winner');
  await expect(popup.locator('.hk-note').first()).toHaveValue('Second server');
  await popup.locator('.hk-value').last().fill('changed-first');
  await configBarrier(popup);
  expect(await requestValue()).toBe('changed-first');
});

test('moving the only enabled IP to the front preserves its request value and disabled alternatives', async ({ context, openPopup }) => {
  let popup = await openPopup();
  for (let index = 0; index < 3; index++) {
    if (index) await popup.locator('#addHeaderBtn').click();
    await popup.locator('.hk-name').last().fill('X-Forwarded-For');
    await popup.locator('.hk-value').last().fill(`192.0.2.${index + 1}`);
  }
  await toggleComments(popup);
  await popup.locator('.hk-note').nth(0).fill('Occasional');
  await popup.locator('.hk-note').nth(1).fill('Frequent');
  await popup.locator('.hk-note').nth(2).fill('Backup');
  await popup.locator('.hk-toggle').nth(0).uncheck();
  await popup.locator('.hk-toggle').nth(2).uncheck();
  await configBarrier(popup);
  const requestPage = await context.newPage();
  const requestValue = async () => {
    const response = await requestPage.goto(`${echoOrigin}/ip?nonce=${Date.now()}`);
    return (await response.json())['x-forwarded-for'];
  };
  expect(await requestValue()).toBe('192.0.2.2');
  await enterReorder(popup);
  await popup.locator('.hk-header-grip').nth(1).press('Home');
  await configBarrier(popup);
  expect(await requestValue()).toBe('192.0.2.2');
  await popup.locator('#reorderDone').click();
  await popup.close();
  popup = await openPopup();
  await expect(popup.locator('.hk-value').first()).toHaveValue('192.0.2.2');
  await expect(popup.locator('.hk-note').first()).toHaveValue('Frequent');
  await expect(popup.locator('.hk-toggle').first()).toBeChecked();
  await expect(popup.locator('.hk-toggle').nth(1)).not.toBeChecked();
  await expect(popup.locator('.hk-toggle').nth(2)).not.toBeChecked();
  expect(await requestValue()).toBe('192.0.2.2');
});

test('scrolls a long Header list while dragging and Escape cancels the move', async ({ openPopup }) => {
  const popup = await openPopup();
  await popup.setViewportSize({ width: 480, height: 400 });
  await popup.evaluate(async () => {
    const state = await chrome.runtime.sendMessage({ action: 'getConfigs' });
    const response = await chrome.runtime.sendMessage({
      action: 'updateSet',
      data: {
        id: state.data[0].id,
        config: { active: true, headers: Array.from({ length: 18 }, (_, index) => ({
          name: `X-Server-${index}`, value: String(index), note: `Server ${index}`
        })) }
      }
    });
    if (!response.success) throw new Error(response.error);
  });
  await popup.reload();
  await expect(popup.locator('.hk-header-row')).toHaveCount(18);
  await enterReorder(popup);
  const handle = await popup.locator('.hk-header-grip').first().boundingBox();
  await popup.mouse.move(handle.x + handle.width / 2, handle.y + handle.height / 2);
  await popup.mouse.down();
  await popup.mouse.move(handle.x + handle.width / 2, 390, { steps: 4 });
  await expect.poll(() => popup.evaluate(() => window.scrollY)).toBeGreaterThan(100);
  await popup.keyboard.press('Escape');
  await popup.mouse.up();
  await expect(popup.locator('.hk-drag-ghost')).toHaveCount(0);
  await expect(popup.locator('.hk-value').first()).toHaveValue('0');
  await expect(popup.locator('#reorderUndo')).toBeDisabled();
  await configBarrier(popup);
  const headers = await configBarrier(popup);
  expect(headers[0].headers.map(header => header.value))
    .toEqual(Array.from({ length: 18 }, (_, index) => String(index)));
});
