import {
  buildRequestCondition,
  hasConditionConstraints,
  normalizeExcludedDomains,
  normalizeMethods,
  normalizeRequestMatch,
  normalizeResourceTypes,
  requestMatchMatchesUrl,
  RESOURCE_TYPES
} from '../src/core/conditions.js';

describe('Ограничения условий запроса', () => {
  test('нормализует методы, типы ресурсов, сторону и исключения', () => {
    expect(normalizeMethods('get, post, INVALID')).toEqual(['GET', 'POST']);
    expect(normalizeMethods(['DELETE', 'get', 'GET'])).toEqual(['DELETE', 'GET']);
    expect(normalizeResourceTypes('script, image, unknown')).toEqual(['script', 'image']);
    expect(normalizeExcludedDomains('*.Example.com, .skip.test., bad domain'))
      .toEqual(['example.com', 'skip.test', 'bad domain']);
  });

  test('определяет наличие ограничений и валидность доменов исключений', () => {
    expect(hasConditionConstraints({ expression: '' })).toBe(false);
    expect(hasConditionConstraints({ methods: ['get'] })).toBe(true);
    expect(hasConditionConstraints({ party: 'third' })).toBe(true);
    expect(hasConditionConstraints({ excludedDomains: ['example.com'] })).toBe(true);
    expect(hasConditionConstraints(null)).toBe(false);

    const valid = normalizeRequestMatch({
      expression: '*.example.com',
      methods: ['post'],
      resourceTypes: ['xmlhttprequest'],
      party: 'third',
      excludedDomains: ['*.skip.example.com']
    });
    expect(valid.validation.valid).toBe(true);
    expect(valid.methods).toEqual(['POST']);
    expect(valid.resourceTypes).toEqual(['xmlhttprequest']);
    expect(valid.party).toBe('third');
    expect(valid.excludedDomains).toEqual(['skip.example.com']);

    const invalid = normalizeRequestMatch({
      expression: '*.example.com',
      excludedDomains: ['bad domain!']
    });
    expect(invalid.validation.valid).toBe(false);
    expect(invalid.validation.reason).toContain('Некорректный домен');
  });

  test('строит DNR-условие с методами, типом стороны и исключениями', () => {
    const condition = buildRequestCondition({
      expression: '*.example.com',
      methods: ['get', 'post'],
      resourceTypes: ['script', 'xmlhttprequest'],
      party: 'first',
      excludedDomains: ['*.skip.example.com']
    });
    expect(condition.resourceTypes).toEqual(['script', 'xmlhttprequest']);
    expect(condition.requestMethods).toEqual(['get', 'post']);
    expect(condition.domainType).toBe('firstParty');
    expect(condition.excludedRequestDomains).toEqual(['skip.example.com']);
    expect(condition.regexFilter).toContain('example\\.com');
  });

  test('условие без выражения, но с методами применяется ко всем URL', () => {
    const condition = buildRequestCondition({
      expression: '',
      methods: ['POST'],
      party: 'third'
    });
    expect(condition).toEqual({
      resourceTypes: [...RESOURCE_TYPES],
      requestMethods: ['post'],
      domainType: 'thirdParty'
    });
    expect(buildRequestCondition({
      expression: '',
      excludedDomains: ['bad domain!']
    })).toBeNull();
  });

  test('учитывает ограничения при проверке URL и запроса', () => {
    const match = normalizeRequestMatch({
      expression: '*.example.com',
      methods: ['POST'],
      resourceTypes: ['xmlhttprequest'],
      party: 'third',
      excludedDomains: ['skip.example.com']
    });
    const url = 'https://api.example.com/v1';
    expect(requestMatchMatchesUrl(match, url, {
      method: 'POST',
      resourceType: 'xmlhttprequest',
      initiatorUrl: 'https://other.test/'
    })).toBe(true);
    expect(requestMatchMatchesUrl(match, url, {
      method: 'GET',
      resourceType: 'xmlhttprequest',
      initiatorUrl: 'https://other.test/'
    })).toBe(false);
    expect(requestMatchMatchesUrl(match, url, {
      method: 'POST',
      resourceType: 'image',
      initiatorUrl: 'https://other.test/'
    })).toBe(false);
    expect(requestMatchMatchesUrl(match, url, {
      method: 'POST',
      resourceType: 'xmlhttprequest',
      initiatorUrl: 'https://example.com/'
    })).toBe(false);
    expect(requestMatchMatchesUrl(match, 'https://skip.example.com/x', {
      method: 'POST',
      resourceType: 'xmlhttprequest',
      initiatorUrl: 'https://other.test/'
    })).toBe(false);
    expect(requestMatchMatchesUrl(match, 'https://sub.skip.example.com/x', {
      method: 'POST',
      resourceType: 'xmlhttprequest',
      initiatorUrl: 'https://other.test/'
    })).toBe(false);
  });
});
