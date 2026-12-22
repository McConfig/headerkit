import { HeaderSet } from '../src/core/HeaderSet.js';
import { SetStore } from '../src/core/SetStore.js';
import {
  buildRequestCondition,
  isAllRequestsMatch,
  normalizeRequestMatch,
  parseRequestExpression,
  RequestFilterLimits,
  requestMatchMatchesUrl
} from '../src/core/conditions.js';

describe('Profile model migration', () => {
  test('migrates the flat config to Profile → Rule → Match → Action storage', () => {
    const profile = new HeaderSet({
      id: 'legacy',
      name: 'Legacy',
      enabled: true,
      scope: { type: 'domain', value: 'example.com' },
      headers: [
        {
          name: 'X-Request',
          value: 'request',
          type: 'request',
          enabled: true
        },
        {
          name: 'X-Response',
          value: 'response',
          type: 'response',
          enabled: true
        }
      ]
    });

    const stored = profile.toJSON();
    expect(stored.active).toBe(true);
    expect(stored).not.toHaveProperty('enabled');
    expect(stored).not.toHaveProperty('headers');
    expect(stored.rules).toHaveLength(1);
    expect(stored.rules[0].conditions[0].expression).toBe('*.example.com');
    expect(stored.rules[0].headers.map(header => header.direction)).toEqual([
      'request',
      'response'
    ]);
  });

  test('uses allRequests until an enabled valid Filter has entered content', () => {
    const profile = new HeaderSet({ headers: [] });
    expect(isAllRequestsMatch(profile.primaryRule.conditions[0])).toBe(true);

    profile.conditions = [{ expression: '', enabled: true }];
    expect(profile.conditions).toHaveLength(1);
    expect(profile.primaryRule.conditions.some(isAllRequestsMatch)).toBe(true);

    profile.conditions = [{ expression: '/^(a+)+$/', enabled: true }];
    expect(profile.conditions).toHaveLength(1);
    expect(profile.primaryRule.conditions.some(isAllRequestsMatch)).toBe(true);

    profile.conditions = [
      { expression: '', enabled: true },
      { expression: 'api.example.com', enabled: false }
    ];
    expect(profile.primaryRule.conditions).toHaveLength(3);
    expect(profile.primaryRule.conditions.some(isAllRequestsMatch)).toBe(true);

    profile.conditions = [
      { expression: 'api.example.com', enabled: false },
      { expression: 'staging.example.com', enabled: true }
    ];
    expect(profile.primaryRule.conditions).toHaveLength(2);
    expect(profile.primaryRule.conditions.some(isAllRequestsMatch)).toBe(false);

    profile.conditions = [];
    expect(profile.primaryRule.conditions).toHaveLength(1);
    expect(isAllRequestsMatch(profile.primaryRule.conditions[0])).toBe(true);
  });

  test('duplicates nested IDs and keeps the duplicate active', () => {
    const source = new HeaderSet({
      name: 'Source',
      active: false,
      headers: [{ name: 'X-Test', value: '1', enabled: true }],
      conditions: [{ expression: '*.example.com', enabled: true }]
    });
    const duplicate = HeaderSet.duplicate(source, 'Source copy');

    expect(duplicate.active).toBe(true);
    expect(duplicate.id).not.toBe(source.id);
    expect(duplicate.primaryRule.id).not.toBe(source.primaryRule.id);
    expect(duplicate.headers[0].id).not.toBe(source.headers[0].id);
    expect(duplicate.conditions[0].id).not.toBe(source.conditions[0].id);
  });

  test('activates and selects newly created and duplicated Profiles', async () => {
    const service = new SetStore();
    service.storage = { set: jest.fn(async () => {}) };
    service.sets = [new HeaderSet({
      name: 'Без названия',
      active: true,
      headers: [{ name: 'X-Test', value: '1', enabled: true }]
    })];
    service.uiState = {
      selectedSetId: service.sets[0].id,
      profileModeActivated: false
    };

    const created = await service.createSet();
    expect(service.sets[0].name).toBe('Набор 1');
    expect(created.active).toBe(true);
    expect(service.uiState.selectedSetId).toBe(created.id);

    created.active = false;
    const duplicate = await service.duplicateSet(created.id);
    expect(duplicate.active).toBe(true);
    expect(service.uiState.selectedSetId).toBe(duplicate.id);
  });
});

describe('Request Filter matching and compilation', () => {
  test('keeps popup matching consistent for host, wildcard, URL, and regex conditions', () => {
    const cases = [
      ['api.example.com', 'https://api.example.com/v1', true],
      ['api.example.com', 'https://www.example.com/v1', false],
      ['*.example.com', 'https://example.com/v1', true],
      ['*.example.com', 'https://api.example.com/v1', true],
      ['https://api.example.com/v1/*', 'https://api.example.com/v1/users', true],
      ['^https://api\\.example\\.com/v[0-9]+/', 'https://api.example.com/v2/users', true]
    ];

    cases.forEach(([expression, url, expected]) => {
      expect(requestMatchMatchesUrl(
        normalizeRequestMatch({ expression }),
        url
      )).toBe(expected);
    });
  });

  test('matches real-world HeaderKit and Google URL regex cases', () => {
    const cases = [
      {
        expression: '^https://([a-z0-9-]+\\.)*headerkit\\.com(/|$)',
        matches: [
          'https://headerkit.com/',
          'https://headerkit.com/s',
          'https://docs.headerkit.com/guide',
          'https://api.headerkit.com/v1/profile'
        ],
        misses: [
          'https://headerkit.com.evil.com/',
          'https://google.com/'
        ]
      },
      {
        expression: '^https://www\\.google\\.com/search(\\?|$)',
        matches: [
          'https://www.google.com/search?q=headerkit',
          'https://www.google.com/search?q=chrome+extension&hl=en'
        ],
        misses: [
          'https://www.google.com/',
          'https://mail.google.com/',
          'https://www.google.com/maps'
        ]
      },
      {
        expression: '^https://www\\.google\\.(com|com\\.hk|co\\.uk)(/|$)',
        matches: [
          'https://www.google.com/',
          'https://www.google.com.hk/search?q=headerkit',
          'https://www.google.co.uk/search?q=headers'
        ],
        misses: [
          'https://mail.google.com/',
          'https://www.google.co.jp/'
        ]
      },
      {
        expression: '^https://(www\\.)?(headerkit\\.com|google\\.com)(/|$)',
        matches: [
          'https://headerkit.com/',
          'https://www.headerkit.com/',
          'https://google.com/',
          'https://www.google.com/search?q=headerkit'
        ],
        misses: [
          'https://docs.headerkit.com/',
          'https://mail.google.com/',
          'https://github.com/'
        ]
      },
      {
        expression: '^https://headerkit\\.com/.*\\.(js|css|png)(\\?|$)',
        matches: [
          'https://headerkit.com/assets/app.js',
          'https://headerkit.com/styles/main.css',
          'https://headerkit.com/logo.png?v=2'
        ],
        misses: [
          'https://headerkit.com/',
          'https://headerkit.com/api/profile',
          'https://cdn.headerkit.com/app.js'
        ]
      }
    ];

    cases.forEach(({ expression, matches, misses }) => {
      const filter = normalizeRequestMatch({ expression });
      expect(filter.validation.valid).toBe(true);
      matches.forEach(url => {
        expect(requestMatchMatchesUrl(filter, url)).toBe(true);
      });
      misses.forEach(url => {
        expect(requestMatchMatchesUrl(filter, url)).toBe(false);
      });
    });
  });

  test('compiles enabled Filters with OR semantics and excludes disabled Filters', () => {
    const service = new SetStore();
    const profile = new HeaderSet({
      active: true,
      headers: [{ name: 'X-Test', value: '1', enabled: true }],
      conditions: [
        { expression: 'api.example.com', enabled: true },
        { expression: '*.internal.example.com', enabled: true },
        { expression: 'off.example.com', enabled: false }
      ]
    });

    const rules = service.buildDnrRules([profile]);
    expect(rules).toHaveLength(2);
    expect(rules.every(rule => rule.action.requestHeaders[0].header === 'X-Test'))
      .toBe(true);
  });

  test('applies to all requests when every Filter is disabled', () => {
    const service = new SetStore();
    const profile = new HeaderSet({
      active: true,
      headers: [{ name: 'X-Test', value: '1', enabled: true }],
      conditions: [
        { expression: 'api.example.com', enabled: false },
        { expression: '*.internal.example.com', enabled: false }
      ]
    });

    const rules = service.buildDnrRules([profile]);
    expect(rules).toHaveLength(1);
    expect(rules[0].condition).not.toHaveProperty('regexFilter');
  });

  test('keeps applying to all requests while the only Filter is blank', () => {
    const service = new SetStore();
    const profile = new HeaderSet({
      active: true,
      headers: [{ name: 'X-Test', value: '1', enabled: true }],
      conditions: [{ expression: '', enabled: true }]
    });

    const rules = service.buildDnrRules([profile]);
    expect(rules).toHaveLength(1);
    expect(rules[0].condition).not.toHaveProperty('regexFilter');
  });
});

describe('Request Filter safety limits', () => {
  test('rejects abnormal length, wildcard count, and risky regex features', () => {
    expect(parseRequestExpression(
      'a'.repeat(RequestFilterLimits.MAX_EXPRESSION_LENGTH + 1)
    )).toEqual(expect.objectContaining({
      valid: false,
      reason: expect.stringContaining('1024')
    }));

    expect(parseRequestExpression(
      `^${'a'.repeat(RequestFilterLimits.MAX_REGEX_LENGTH)}`
    )).toEqual(expect.objectContaining({
      valid: false,
      reason: expect.stringContaining('512')
    }));

    expect(parseRequestExpression(
      `api${'*x'.repeat(RequestFilterLimits.MAX_WILDCARDS + 1)}.example.com`
    )).toEqual(expect.objectContaining({
      valid: false,
      reason: expect.stringContaining('32')
    }));

    expect(parseRequestExpression('/^(a+)+$/')).toEqual(expect.objectContaining({
      valid: false,
      reason: 'Регулярное выражение содержит повторяющуюся вложенную конструкцию'
    }));
    expect(parseRequestExpression('^https://(?!evil)')).toEqual(expect.objectContaining({
      valid: false,
      reason: 'Конструкции lookaround в регулярном выражении не поддерживаются'
    }));
    expect(parseRequestExpression('/^(a+)\\1$/')).toEqual(expect.objectContaining({
      valid: false,
      reason: 'Обратные ссылки в регулярном выражении не поддерживаются'
    }));
  });

  test('keeps common grouped URL regex valid', () => {
    expect(parseRequestExpression(
      '^https://([a-z0-9-]+\\.)*example\\.com/'
    )).toEqual(expect.objectContaining({
      valid: true,
      kind: 'regex'
    }));
  });

  test('classifies the reviewed ReDoS regression corpus without broad false positives', () => {
    const blocked = [
      '^(a+)+$',
      '^(a*)*$',
      '^(a+)*$',
      '^(a|a)+$',
      '^(a|aa)+$',
      '^([a-zA-Z]+)*$',
      '^(([a-z])+.)+[A-Z]([a-z])+$',
      '^([a-zA-Z0-9])(([\\-.]|[_]+)?([a-zA-Z0-9]+))*'
        + '(@){1}[a-z0-9]+[.]{1}(([a-z]{2,3})|'
        + '([a-z]{2,3}[.]{1}[a-z]{2,3}))$',
      '^(a{1,100}){1,100}$',
      '(a?){50}a{50}',
      '^(([a-z])+)+$',
      '(x+x+)+y'
    ];

    blocked.forEach(expression => {
      expect(parseRequestExpression(expression)).toEqual(
        expect.objectContaining({ valid: false })
      );
    });

    expect(parseRequestExpression('^(a|ab)*c$')).toEqual(
      expect.objectContaining({
        valid: true,
        kind: 'regex'
      })
    );
  });

  test('keeps a timed-out Filter as an invalid draft and omits its rule', () => {
    const match = normalizeRequestMatch({
      expression: '^https://api\\.example\\.com/',
      runtimeValidationReason: 'Фильтр слишком сложный для безопасной проверки'
    });

    expect(match.validation).toEqual({
      valid: false,
      reason: 'Фильтр слишком сложный для безопасной проверки'
    });
    expect(buildRequestCondition(match, ['xmlhttprequest'])).toBeNull();
    expect(requestMatchMatchesUrl(match, 'https://api.example.com/users'))
      .toBe(false);
  });
});
