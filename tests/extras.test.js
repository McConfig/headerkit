import { HeaderSet } from '../src/core/HeaderSet.js';
import { SetStore } from '../src/core/SetStore.js';
import {
  parseSetFile,
  parseTransferFile,
  serializeAllSets,
  serializeSet
} from '../src/core/transfer.js';
import { buildTestResult, collectTestJobs } from '../src/core/tester.js';
import { normalizeCookie, validateCookie, cookieToHeaderAction } from '../src/core/cookies.js';
import { normalizeCsp, validateCsp, buildCspValue, cspToHeaderAction } from '../src/core/csp.js';
import { normalizeRedirect, validateRedirect } from '../src/core/redirects.js';
import { headerOperationError } from '../src/core/operations.js';

describe('append, remove и response-заголовки в DNR', () => {
  test('компилирует set, append и remove с разными направлениями', () => {
    const svc = new SetStore();
    const set = new HeaderSet({
      name: 'Операции',
      active: true,
      headers: [
        { name: 'Accept', value: 'text/html', enabled: true, operation: 'append' },
        { name: 'X-Debug', value: '1', enabled: true, operation: 'remove' },
        { name: 'X-Response', value: 'yes', enabled: true, direction: 'response', operation: 'append' }
      ],
      conditions: [{ expression: '*.example.com', enabled: true }]
    });
    const rules = svc.buildDnrRules([set]);
    expect(rules).toHaveLength(1);
    expect(rules[0].action.requestHeaders).toEqual([
      { header: 'Accept', operation: 'append', value: 'text/html' },
      { header: 'X-Debug', operation: 'remove' }
    ]);
    expect(rules[0].action.responseHeaders).toEqual([
      { header: 'X-Response', operation: 'append', value: 'yes' }
    ]);
  });

  test('не пропускает append request-заголовка вне белого списка Chrome', () => {
    expect(headerOperationError('request', 'append', 'X-Custom')).toContain('X-Custom');
    expect(headerOperationError('request', 'append', 'Accept')).toBe('');
    expect(headerOperationError('response', 'append', 'X-Custom')).toBe('');
    const svc = new SetStore();
    const set = new HeaderSet({
      name: 'Плохой append',
      active: true,
      headers: [
        { name: 'X-Custom', value: '1', enabled: true, operation: 'append' },
        { name: 'User-Agent', value: 'Test', enabled: true, operation: 'append' }
      ],
      conditions: [{ expression: 'example.com', enabled: true }]
    });
    const actions = svc.buildDnrRules([set])[0].action.requestHeaders;
    expect(actions).toEqual([
      { header: 'User-Agent', operation: 'append', value: 'Test' }
    ]);
  });
});

describe('редиректы', () => {
  test('статический редирект и подстановка групп регулярки', () => {
    const svc = new SetStore();
    const set = new HeaderSet({
      name: 'Редиректы',
      active: true,
      redirects: [
        {
          id: 'static',
          enabled: true,
          target: 'https://new.example.com/',
          condition: { expression: 'old.example.com' }
        },
        {
          id: 'regex',
          enabled: true,
          target: 'https://new.example.com/$1',
          condition: { expression: '/^https:\/\/old\\.example\\.com\/(.*)$/i' }
        }
      ],
      headers: []
    });
    const rules = svc.buildDnrRules([set]);
    expect(rules).toHaveLength(2);
    expect(rules[0].action).toEqual({
      type: 'redirect',
      redirect: { url: 'https://new.example.com/' }
    });
    expect(rules[1].action).toEqual({
      type: 'redirect',
      redirect: { regexSubstitution: 'https://new.example.com/\\1' }
    });
    expect(rules[1].condition.regexFilter).toContain('old');
  });

  test('валидирует цель и группы захвата', () => {
    expect(validateRedirect(normalizeRedirect({
      target: 'ftp://bad', condition: { expression: 'example.com' }
    }))).toContain('HTTP(S)');
    expect(validateRedirect(normalizeRedirect({
      target: 'https://a.test/$2', condition: { expression: 'https://a.test/*' }
    }))).toContain('$2');
    expect(validateRedirect(normalizeRedirect({
      target: 'https://a.test/$1', condition: { expression: 'a.test' }
    }))).toContain('масок');
  });

  test('редирект без условия действует на все запросы', () => {
    const set = new HeaderSet({
      name: 'Все',
      active: true,
      redirects: [{ target: 'https://a.test/' }]
    });
    const rules = new SetStore().buildDnrRules([set]);
    expect(rules).toHaveLength(1);
    expect(rules[0].condition.resourceTypes).toContain('main_frame');
  });
});

describe('Cookie и Set-Cookie', () => {
  test('собирает Cookie и Set-Cookie со всеми атрибутами', () => {
    expect(cookieToHeaderAction({
      direction: 'request',
      operation: 'append',
      name: 'sid',
      value: 'abc'
    })).toEqual(expect.objectContaining({
      direction: 'request',
      operation: 'append',
      name: 'Cookie',
      value: 'sid=abc'
    }));
    const response = cookieToHeaderAction({
      direction: 'response',
      operation: 'set',
      name: 'sid',
      value: 'abc',
      domain: 'example.com',
      path: '/app',
      expires: '2030-01-02T03:04:05Z',
      maxAge: '3600',
      sameSite: 'Lax',
      secure: true,
      httpOnly: true,
      partitioned: true
    });
    expect(response.name).toBe('Set-Cookie');
    expect(response.value).toBe(
      'sid=abc; Domain=example.com; Path=/app; '
      + `Expires=${new Date('2030-01-02T03:04:05Z').toUTCString()}; `
      + 'Max-Age=3600; SameSite=Lax; Secure; HttpOnly; Partitioned'
    );
  });

  test('удаление не требует имени и компилируется в remove всего заголовка', () => {
    const cookie = normalizeCookie({
      direction: 'response',
      operation: 'remove',
      name: '',
      value: '',
      condition: { expression: 'example.com' }
    });
    expect(validateCookie(cookie)).toBe('');
    expect(cookieToHeaderAction(cookie)).toEqual(expect.objectContaining({
      direction: 'response',
      operation: 'remove',
      name: 'Set-Cookie',
      value: ''
    }));
    const rules = new SetStore().buildDnrRules([new HeaderSet({
      name: 'Удалить cookie',
      active: true,
      cookies: [cookie],
      headers: []
    })]);
    expect(rules[0].action.responseHeaders).toEqual([
      { header: 'Set-Cookie', operation: 'remove' }
    ]);
  });

  test('проверяет опасные значения и атрибуты', () => {
    expect(validateCookie({ name: 'bad name', value: 'x' })).toContain('Имя');
    expect(validateCookie({ name: 'sid', value: 'a;b' })).toContain('Значение');
    expect(validateCookie({ name: 'sid', value: 'a', path: 'no' })).toContain('/');
    expect(validateCookie({ name: 'sid', value: 'a', maxAge: '1.5' })).toContain('Max-Age');
    expect(validateCookie({ name: 'sid', value: 'a', partitioned: true })).toContain('Secure');
  });
});

describe('Конструктор CSP', () => {
  test('собирает директивы, дополнительные строки и режим', () => {
    const rule = normalizeCsp({
      mode: 'reportOnly',
      directives: {
        'default-src': "'self'",
        'script-src': "'self' https://cdn.example.com",
        'img-src': ''
      },
      extra: 'upgrade-insecure-requests; report-uri /csp'
    });
    expect(validateCsp(rule)).toBe('');
    expect(buildCspValue(rule)).toBe(
      "default-src 'self'; script-src 'self' https://cdn.example.com; "
      + 'upgrade-insecure-requests; report-uri /csp'
    );
    const action = cspToHeaderAction(rule);
    expect(action.name).toBe('Content-Security-Policy-Report-Only');
    expect(action.operation).toBe('set');
    const rules = new SetStore().buildDnrRules([new HeaderSet({
      name: 'CSP',
      active: true,
      csp: [rule],
      headers: []
    })]);
    expect(rules[0].action.responseHeaders[0]).toEqual({
      header: 'Content-Security-Policy-Report-Only',
      operation: 'set',
      value: buildCspValue(rule)
    });
  });

  test('отклоняет пустую политику, перевод строки и точку с запятой в значении директивы', () => {
    expect(validateCsp(normalizeCsp({}))).toContain('директиву');
    expect(validateCsp(normalizeCsp({
      directives: { 'default-src': "'self'\nhttps:" }
    }))).toContain('управляющие');
    expect(validateCsp(normalizeCsp({
      directives: { 'default-src': "'self'; script-src 'none'" }
    }))).toContain('точку с запятой');
  });
});

describe('Импорт, экспорт и тестер новых сущностей', () => {
  function fullSet() {
    return new HeaderSet({
      name: 'Полный',
      active: true,
      headers: [
        { name: 'Accept', value: 'text/html', operation: 'append' },
        { name: 'X-Removed', value: '', operation: 'remove' }
      ],
      conditions: [{ expression: '*.example.com', enabled: true }],
      redirects: [{
        target: 'https://new.example.com/$1',
        condition: { expression: 'https://old.example.com/*', enabled: true },
        note: 'переезд'
      }],
      cookies: [
        { direction: 'response', operation: 'set', name: 'sid', value: '1', path: '/', secure: true },
        { direction: 'request', operation: 'remove', name: '' }
      ],
      csp: [{
        mode: 'enforce',
        directives: { 'default-src': "'self'" },
        extra: 'frame-ancestors \'none\''
      }]
    });
  }

  test('экспортирует и импортирует все новые коллекции без потери данных', () => {
    const original = fullSet();
    const json = serializeSet(original);
    const parsed = JSON.parse(json);
    expect(parsed.set.redirects).toHaveLength(1);
    expect(parsed.set.cookies).toHaveLength(2);
    expect(parsed.set.csp).toHaveLength(1);

    const imported = parseSetFile(json);
    expect(imported.redirects[0]).toEqual(expect.objectContaining({
      target: 'https://new.example.com/$1', note: 'переезд'
    }));
    expect(imported.cookies).toHaveLength(2);
    expect(imported.cookies[1]).toEqual(expect.objectContaining({
      direction: 'request', operation: 'remove', name: ''
    }));
    expect(imported.csp[0].mode).toBe('enforce');
    expect(serializeSet(imported)).toBe(json);
  });

  test('экспортирует новые коллекции в файл всех наборов', () => {
    const json = serializeAllSets([fullSet()]);
    const parsed = parseTransferFile(json);
    expect(parsed.kind).toBe('sets');
    expect(parsed.sets[0].redirects).toHaveLength(1);
    expect(parsed.sets[0].cookies).toHaveLength(2);
    expect(parsed.sets[0].csp).toHaveLength(1);
  });

  test('отклоняет некорректные редирект, Cookie и CSP при импорте', () => {
    expect(() => parseSetFile(JSON.stringify({
      name: 'Плохой редирект',
      headers: [],
      redirects: [{ target: 'ftp://bad' }]
    }))).toThrow('Некорректный редирект');
    expect(() => parseSetFile(JSON.stringify({
      name: 'Плохая Cookie',
      headers: [],
      cookies: [{ name: 'bad name', value: 'x' }]
    }))).toThrow('Некорректная запись Cookie');
    expect(() => parseSetFile(JSON.stringify({
      name: 'Плохая CSP',
      headers: [],
      csp: [{ directives: { 'default-src': "'self'; bad" } }]
    }))).toThrow('Некорректная политика CSP');
  });

  test('дублирование набора создаёт новые идентификаторы новых сущностей', () => {
    const copy = HeaderSet.duplicate(fullSet(), 'Копия');
    expect(copy.redirects[0].id).not.toBe(fullSet().redirects[0].id);
    expect(copy.cookies[0].id).not.toBe(fullSet().cookies[0].id);
    expect(copy.csp[0].id).not.toBe(fullSet().csp[0].id);
  });

  test('тестер учитывает отдельные условия редиректов, Cookie и CSP', () => {
    const set = new HeaderSet({
      name: 'Тестер',
      active: true,
      headers: [],
      redirects: [{
        target: 'https://new.example.com/',
        condition: { expression: 'old.example.com' }
      }],
      cookies: [{
        direction: 'response', operation: 'set', name: 'sid', value: '1',
        condition: { expression: 'api.example.com' }
      }],
      csp: [{
        directives: { 'default-src': "'self'" },
        condition: { expression: '*.example.com' }
      }]
    });
    const { jobs, autoFireSetIds } = collectTestJobs([set]);
    expect(jobs.length).toBeGreaterThanOrEqual(3);

    const result = buildTestResult([set], {
      matchedKeys: new Set([
        `set::${set}`,
        ...[set.redirects[0], set.cookies[0], set.csp[0]]
          .map(item => `${set.id}::${item.condition.id}`)
      ]),
      autoFireSetIds
    });
    expect(result.firedSets).toHaveLength(1);
    expect(result.firedSets[0].redirects).toHaveLength(1);
    expect(result.firedSets[0].cookies).toHaveLength(1);
    expect(result.firedSets[0].csp).toHaveLength(1);
    expect(result.finalHeaders.map(header => header.name)).toEqual(
      expect.arrayContaining(['Set-Cookie', 'Content-Security-Policy'])
    );
  });
});
