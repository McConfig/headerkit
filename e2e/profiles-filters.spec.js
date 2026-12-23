const http = require('node:http');
const path = require('node:path');
const { configBarrier, expect, test } = require('./fixtures');

let echoServer;
let echoOrigin;

test.beforeAll(async () => {
  echoServer = http.createServer((request, response) => {
    response.writeHead(200, {
      'Cache-Control': 'no-store',
      'Content-Type': 'application/json'
    });
    response.end(JSON.stringify({ headers: request.headers }));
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

test('keeps an unsafe Filter as a draft while applying to all requests', async ({
  context,
  openPopup
}) => {
  const popup = await openPopup();
  await popup.locator('.hk-name').fill('X-Filter-Safety');
  await popup.locator('.hk-value').fill('protected');
  await popup.locator('#addConditionBtn').click();

  const filterInput = popup.locator('.hk-condition-input');
  const filterError = popup.locator('.hk-condition-error');
  const rejectedExpressions = [
    {
      expression: '(a+)+$',
      reason: 'Регулярное выражение содержит повторяющуюся вложенную конструкцию'
    },
    {
      expression: '^(a|aa)+$',
      reason: 'Регулярное выражение содержит неоднозначную повторяющуюся альтернативу'
    },
    {
      expression: '^(a{1,100}){1,100}$',
      reason: 'Регулярное выражение содержит повторяющуюся вложенную конструкцию'
    }
  ];
  for (const rejected of rejectedExpressions) {
    await filterInput.fill(rejected.expression);
    await expect(filterInput).toBeFocused();
    await expect(filterInput).toHaveValue(rejected.expression);
    await expect(filterInput).toHaveAttribute('aria-invalid', 'true');
    await expect(filterInput).toHaveCSS('border-color', 'rgb(180, 35, 24)');
    await expect(filterError).toBeVisible();
    await expect(filterError).toHaveText(rejected.reason);
  }
  await expect(filterInput).toHaveAttribute(
    'aria-describedby',
    await filterError.getAttribute('id')
  );
  await configBarrier(popup);

  let safetyRules = await popup.evaluate(async () => {
    const rules = await chrome.declarativeNetRequest.getDynamicRules();
    return rules.filter(rule =>
      (rule.action.requestHeaders || []).some(header =>
        header.header.toLowerCase() === 'x-filter-safety'
      )
    );
  });
  expect(safetyRules).toHaveLength(1);
  expect(safetyRules[0].condition).not.toHaveProperty('regexFilter');

  const requestPage = await context.newPage();
  let response = await requestPage.goto(`${echoOrigin}/unsafe-filter`);
  let body = await response.json();
  expect(body.headers['x-filter-safety']).toBe('protected');

  await filterInput.fill(`${echoOrigin}/safe*`);
  await expect(filterInput).toBeFocused();
  await expect(filterInput).toHaveAttribute('aria-invalid', 'false');
  await expect(filterError).toBeHidden();
  await configBarrier(popup);

  safetyRules = await popup.evaluate(async () => {
    const rules = await chrome.declarativeNetRequest.getDynamicRules();
    return rules.filter(rule =>
      (rule.action.requestHeaders || []).some(header =>
        header.header.toLowerCase() === 'x-filter-safety'
      )
    );
  });
  expect(safetyRules).toHaveLength(1);

  response = await requestPage.goto(`${echoOrigin}/safe-path`);
  body = await response.json();
  expect(body.headers['x-filter-safety']).toBe('protected');

  response = await requestPage.goto(`${echoOrigin}/outside`);
  body = await response.json();
  expect(body.headers['x-filter-safety']).toBeUndefined();
});

test('runs multiple Profiles and limits one Profile with a Filter', async ({
  context,
  openPopup
}) => {
  const popup = await openPopup();
  const pageErrors = [];
  popup.on('pageerror', error => pageErrors.push(error.message));

  await popup.locator('.hk-name').fill('X-Profile-One');
  await popup.locator('.hk-value').fill('one');
  await configBarrier(popup);

  await popup.locator('#setMenuBtn').click();
  await popup.locator('#addSetBtn').click();
  await expect(popup.locator('#setRenameInput')).toBeVisible();
  await popup.locator('#setRenameInput').fill('HeaderKit Production');
  await popup.locator('#setRenameSave').click();

  await popup.locator('.hk-name').fill('X-Profile-Two');
  await popup.locator('.hk-value').fill('two');
  const profileNameLayout = await popup.locator('.hk-chip.is-active .hk-chip-name').evaluate(element => ({
    clientWidth: element.clientWidth,
    scrollWidth: element.scrollWidth
  }));
  expect(profileNameLayout.scrollWidth).toBeLessThanOrEqual(
    profileNameLayout.clientWidth
  );
  const headerGap = await popup.evaluate(() => {
    const brand = document.querySelector('.hk-brand').getBoundingClientRect();
    const actions = document.querySelector('.hk-top-actions').getBoundingClientRect();
    return actions.left - brand.right;
  });
  expect(headerGap).toBeGreaterThanOrEqual(12);
  await popup.locator('#addConditionBtn').click();
  await expect(popup.locator('#conditionsPanel')).toBeVisible();
  const filterInput = popup.locator('.hk-condition-input');
  await expect(filterInput).toBeFocused();
  await filterInput.pressSequentially(`${echoOrigin}/matched*`);
  await expect(filterInput).toBeFocused();
  await configBarrier(popup);

  await popup.locator('.hk-name').fill('X-Profile-One');
  await popup.locator('.hk-condition-toggle').uncheck();
  await expect(popup.locator('#conditionsSummary .hk-cond-value'))
    .toHaveText('Все запросы');
  await configBarrier(popup);
  await popup.locator('.hk-chip').first().click();
  await expect(popup.locator('.hk-override'))
    .toHaveText('Переопределено профилем «HeaderKit Production» на совпадающих запросах');
  await expect(popup.locator('.hk-header-row')).toHaveClass(/is-overridden/);

  await popup.locator('.hk-chip').last().click();
  await popup.locator('#conditionsSummary').click();
  await popup.locator('.hk-condition-toggle').check();
  await popup.locator('.hk-name').fill('X-Profile-Two');
  await configBarrier(popup);

  await popup.locator('.hk-value').click();
  await expect(filterInput).toHaveValue(`${echoOrigin}/matched*`);
  await expect(popup.locator('#testUrlBtn')).toHaveText('Проверить URL');
  await expect(popup.locator('#conditionsSummary')).not.toContainText('No tab URL');
  await popup.locator('#testUrlBtn').click();
  await expect(popup.locator('#urlTester')).toBeVisible();
  await expect(popup.locator('#urlTesterDone')).toHaveAttribute(
    'aria-label',
    'Закрыть проверку URL'
  );
  const inputStyles = await popup.evaluate(() => {
    const read = selector => {
      const style = getComputedStyle(document.querySelector(selector));
      return {
        fontFamily: style.fontFamily,
        fontSize: style.fontSize,
        color: style.color,
        height: style.height,
        borderRadius: style.borderRadius
      };
    };
    return {
      header: read('.hk-name'),
      filter: read('.hk-condition-input'),
      tester: read('#urlTesterInput')
    };
  });
  for (const styles of [inputStyles.filter, inputStyles.tester]) {
    expect(styles.height).toBe(inputStyles.header.height);
    expect(styles.borderRadius).toBe(inputStyles.header.borderRadius);
    expect(styles.color).toBe(inputStyles.header.color);
  }
  await popup.locator('#urlTesterInput').fill(`${echoOrigin}/matched?check=1`);
  await popup.locator('#urlTesterRun').click();
  await expect(popup.locator('#urlTesterResult')).toContainText('Совпадает по 1 правилу');
  await expect(popup.locator('#urlTesterResult')).toContainText('Срабатывающие наборы');
  await expect(popup.locator('#urlTesterResult')).toContainText('X-Profile-Two: two');
  await expect(popup.locator('#urlTesterResult')).toHaveClass(/is-match/);
  await popup.locator('#urlTesterDone').click();
  await expect(popup.locator('#urlTester')).toBeHidden();
  await expect(popup.locator('#testUrlBtn')).toBeVisible();
  await expect(popup.locator('#testUrlBtn')).toBeFocused();

  const profiles = await popup.evaluate(async () => {
    const response = await chrome.runtime.sendMessage({ action: 'getConfigs' });
    return response.data;
  });
  expect(profiles).toHaveLength(2);
  expect(profiles.every(profile => profile.active)).toBe(true);
  expect(profiles[1].rules[0].conditions[0].expression)
    .toBe(`${echoOrigin}/matched*`);
  expect(profiles[1].rules[0].headers[0].direction).toBe('request');
  const badgeText = await popup.evaluate(() => chrome.action.getBadgeText({}));
  expect(badgeText).toBe('');

  const requestPage = await context.newPage();
  let response = await requestPage.goto(`${echoOrigin}/matched`);
  let body = await response.json();
  expect(body.headers['x-profile-one']).toBe('one');
  expect(body.headers['x-profile-two']).toBe('two');

  response = await requestPage.goto(`${echoOrigin}/outside`);
  body = await response.json();
  expect(body.headers['x-profile-one']).toBe('one');
  expect(body.headers['x-profile-two']).toBeUndefined();

  await popup.locator('.hk-condition-toggle').uncheck();
  await expect(popup.locator('#conditionsSummary .hk-cond-value'))
    .toHaveText('Все запросы');
  await expect(popup.locator('#conditionsSummary .hk-tag-on'))
    .toHaveText('Действует на этой вкладке');
  await configBarrier(popup);
  response = await requestPage.goto(`${echoOrigin}/outside?filter=disabled`);
  body = await response.json();
  expect(body.headers['x-profile-one']).toBe('one');
  expect(body.headers['x-profile-two']).toBe('two');

  await popup.locator('.hk-condition-toggle').check();
  await configBarrier(popup);
  response = await requestPage.goto(`${echoOrigin}/outside?filter=enabled`);
  body = await response.json();
  expect(body.headers['x-profile-one']).toBe('one');
  expect(body.headers['x-profile-two']).toBeUndefined();

  const deleteVisibility = await popup.locator('.hk-del').evaluateAll(buttons =>
    buttons.map(button => getComputedStyle(button).opacity)
  );
  expect(deleteVisibility.every(opacity => opacity === '1')).toBe(true);
  await popup.locator('#app').screenshot({
    path: path.join('test-results', 'headerkit-filter-view.png')
  });

  await popup.locator('#toggleBtn').click();
  await expect(popup.locator('#noticeText'))
    .toHaveText('Пауза. Другие профили остаются активны: 1.');
  await expect(popup.locator('#conditionsSummary')).toHaveAttribute('aria-expanded', 'false');
  await expect(popup.locator('#conditionsPanel')).toBeHidden();
  await expect(popup.locator('#conditionsSummary .hk-cond-value'))
    .toHaveCSS('color', 'rgb(92, 111, 102)');
  await expect(popup.locator('#conditionsSummary .hk-tag-paused')).toHaveText('Пауза');
  await expect(popup.locator('#conditionsSummary .hk-tag-paused i')).toHaveCount(0);
  await expect(popup.locator('#conditionsSummary .hk-tag-paused'))
    .toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
  const pausedControlStyles = await popup.evaluate(() => {
    const label = getComputedStyle(document.querySelector('#conditionsSummary .hk-cond-label'));
    const remove = getComputedStyle(document.querySelector('.hk-remove-header'));
    return {
      labelColor: label.color,
      labelOpacity: label.opacity,
      removeColor: remove.color,
      removeOpacity: remove.opacity
    };
  });
  expect(pausedControlStyles.labelColor).toBe(pausedControlStyles.removeColor);
  await configBarrier(popup);
  response = await requestPage.goto(`${echoOrigin}/matched?paused=1`);
  body = await response.json();
  expect(body.headers['x-profile-one']).toBe('one');
  expect(body.headers['x-profile-two']).toBeUndefined();

  await popup.locator('#toggleBtn').click();
  await expect(popup.locator('#conditionsPanel')).toBeHidden();
  await popup.locator('#conditionsSummary').click();
  await expect(popup.locator('#conditionsPanel')).toBeVisible();
  await popup.locator('.hk-remove-condition').click();
  await expect(popup.locator('.hk-overlay')).toHaveCount(0);
  await expect(popup.locator('#conditionsSection')).toBeHidden();
  await configBarrier(popup);
  response = await requestPage.goto(`${echoOrigin}/outside?filter=deleted`);
  body = await response.json();
  expect(body.headers['x-profile-two']).toBe('two');

  await popup.locator('#toggleBtn').click();
  await configBarrier(popup);

  await expect(popup.locator('.hk-chip')).toHaveCount(2);
  await popup.locator('#setMenuBtn').click();
  await expect(popup.locator('.hk-menu-head')).toHaveText(['Набор', 'Отображение']);
  await expect(popup.locator('.hk-menu-head kbd')).toHaveCount(0);
  await popup.screenshot({
    path: path.join('test-results', 'headerkit-set-menu.png'),
    clip: { x: 0, y: 0, width: 520, height: 320 }
  });
  await popup.locator('.hk-rename-set').click();
  await expect(popup.locator('#setRenameInput')).toBeFocused();
  await popup.keyboard.press('Escape');
  await expect(popup.locator('#setRename')).toBeHidden();
  await expect(popup.locator('[aria-label="Pause all"]')).toHaveCount(0);
  await expect(popup.locator('#importBtn')).toBeVisible();
  await expect(popup.locator('#exportBtn')).toBeVisible();

  await popup.locator('#setMenuBtn').click();
  await popup.locator('.hk-delete-set').click();
  await expect(popup.locator('.hk-overlay')).toBeVisible();
  const dialogGeometry = await popup.evaluate(() => {
    const overlay = document.querySelector('.hk-overlay').getBoundingClientRect();
    const modal = document.querySelector('.hk-modal').getBoundingClientRect();
    return {
      overlay: {
        top: overlay.top,
        left: overlay.left,
        width: overlay.width,
        height: overlay.height
      },
      viewport: {
        width: window.innerWidth,
        height: window.innerHeight
      },
      modalCenter: {
        x: modal.left + modal.width / 2,
        y: modal.top + modal.height / 2
      }
    };
  });
  expect(dialogGeometry.overlay).toEqual({
    top: 0,
    left: 0,
    width: dialogGeometry.viewport.width,
    height: dialogGeometry.viewport.height
  });
  expect(dialogGeometry.modalCenter.x)
    .toBeCloseTo(dialogGeometry.viewport.width / 2, 0);
  expect(dialogGeometry.modalCenter.y)
    .toBeCloseTo(dialogGeometry.viewport.height / 2, 0);
  await popup.locator('[data-action="cancel"]').click();
  expect(pageErrors).toEqual([]);
});
