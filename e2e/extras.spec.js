const http = require('node:http');
const { configBarrier, expect, test } = require('./fixtures');

let server;
let origin;

test.beforeAll(async () => {
  server = http.createServer((request, response) => {
    response.writeHead(200, {
      'Cache-Control': 'no-store',
      'Content-Type': 'text/html; charset=utf-8'
    });
    response.end(`<!doctype html><title>${request.url}</title><p>${request.url}</p>`);
  });
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  origin = `http://127.0.0.1:${server.address().port}`;
});

test.afterAll(async () => {
  if (!server) return;
  await new Promise((resolve, reject) => {
    server.close(error => error ? reject(error) : resolve());
  });
});

test('создаёт редирект, Cookie и CSP через UI и компилирует их в DNR', async ({ openPopup }) => {
  const popup = await openPopup();

  await popup.locator('[data-hk-tab="redirects"]').click();
  await popup.locator('#addRedirectBtn').click();
  await popup.locator('.hk-redirect-target').fill(`${origin}/new`);
  await popup.locator('.hk-redirect-row .hk-item-condition').fill(`${origin}/old`);
  await configBarrier(popup);

  await popup.locator('[data-hk-tab="cookies"]').click();
  await popup.locator('#addCookieBtn').click();
  await popup.locator('.hk-cookie-direction').selectOption('response');
  await popup.locator('.hk-cookie-name').fill('sid');
  await popup.locator('.hk-cookie-value').fill('abc');
  await popup.locator('[data-field="path"]').fill('/');
  await popup.locator('[data-field="secure"]').check();
  await configBarrier(popup);

  await popup.locator('[data-hk-tab="csp"]').click();
  await popup.locator('#addCspBtn').click();
  await popup.locator('[data-field="directive:script-src"]').fill("'self' https://cdn.example.com");
  await expect(popup.locator('.hk-csp-preview-value'))
    .toHaveText("default-src 'self'; script-src 'self' https://cdn.example.com");
  await configBarrier(popup);

  const rules = await popup.evaluate(async () =>
    chrome.declarativeNetRequest.getDynamicRules()
  );
  expect(rules.some(rule => rule.action.type === 'redirect'
    && rule.action.redirect.url === `${origin}/new`)).toBe(true);
  expect(rules.some(rule => (rule.action.responseHeaders || []).some(header =>
    header.header === 'Set-Cookie' && header.value === 'sid=abc; Path=/; Secure'
  ))).toBe(true);
  expect(rules.some(rule => (rule.action.responseHeaders || []).some(header =>
    header.header === 'Content-Security-Policy'
    && header.value.includes("script-src 'self' https://cdn.example.com")
  ))).toBe(true);

  await popup.close();
  const reopened = await openPopup();
  await reopened.locator('[data-hk-tab="redirects"]').click();
  await expect(reopened.locator('.hk-redirect-target')).toHaveValue(`${origin}/new`);
  await reopened.locator('[data-hk-tab="cookies"]').click();
  await expect(reopened.locator('.hk-cookie-name')).toHaveValue('sid');
  await reopened.locator('[data-hk-tab="csp"]').click();
  await expect(reopened.locator('[data-field="directive:script-src"]'))
    .toHaveValue("'self' https://cdn.example.com");
});

test('редирект реально перенаправляет запрос браузера', async ({ context, openPopup }) => {
  const popup = await openPopup();
  await popup.locator('[data-hk-tab="redirects"]').click();
  await popup.locator('#addRedirectBtn').click();
  await popup.locator('.hk-redirect-target').fill(`${origin}/new`);
  await popup.locator('.hk-redirect-row .hk-item-condition').fill(`${origin}/old`);
  await configBarrier(popup);

  const page = await context.newPage();
  await page.goto(`${origin}/old`);
  expect(page.url()).toBe(`${origin}/new`);
});

test('кнопка темы переключает светлую и тёмную тему и запоминает выбор', async ({ openPopup }) => {
  const popup = await openPopup();
  const button = popup.locator('#themeBtn');
  await expect(button).toBeVisible();
  await button.click();
  await expect.poll(() => popup.evaluate(() =>
    document.documentElement.getAttribute('data-theme')
  )).toBe('dark');
  await expect(button).toHaveAttribute('aria-label', 'Включить светлую тему');

  await popup.reload();
  await expect.poll(() => popup.evaluate(() =>
    document.documentElement.getAttribute('data-theme')
  )).toBe('dark');
  await popup.locator('#themeBtn').click();
  await expect.poll(() => popup.evaluate(() =>
    document.documentElement.getAttribute('data-theme')
  )).toBe('light');
});

test('пресет CORS и динамическое значение {{uuid}} попадают в DNR', async ({ openPopup }) => {
  const popup = await openPopup();
  await popup.locator('#presetsBtn').click();
  await popup.locator('.hk-presets-modal [data-preset-id="cors"]').click();
  await configBarrier(popup);

  await popup.locator('#addHeaderBtn').click();
  const row = popup.locator('.hk-header-row').last();
  await row.locator('.hk-name').fill('X-Request-Id');
  await row.locator('.hk-value').fill('{{uuid}}');
  await row.locator('.hk-header-expand').click();
  await expect(row.locator('.hk-header-dynamic')).toBeVisible();
  await expect(row.locator('.hk-dynamic-value')).not.toContainText('{{');
  await configBarrier(popup);

  const rules = await popup.evaluate(async () =>
    chrome.declarativeNetRequest.getDynamicRules()
  );
  const responseHeaders = rules.flatMap(rule => rule.action.responseHeaders || []);
  expect(responseHeaders.some(header =>
    header.header === 'Access-Control-Allow-Origin' && header.value === '*'
  )).toBe(true);
  const requestValues = rules
    .flatMap(rule => rule.action.requestHeaders || [])
    .filter(header => header.header.toLowerCase() === 'x-request-id')
    .map(header => header.value);
  expect(requestValues.length).toBeGreaterThan(0);
  expect(requestValues.every(value => /^[0-9a-f-]{36}$/i.test(value))).toBe(true);
});
