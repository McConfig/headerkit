/**
 * Встроенные пресеты заголовков.
 *
 * applyHeaderPreset добавляет строки пресета в текущий набор, обновляет
 * совпадающие по имени и направлению заголовки и убирает пустые строки.
 */
const USER_AGENT = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) '
  + 'AppleWebKit/537.36 (KHTML, like Gecko) '
  + 'Chrome/131.0.0.0 Safari/537.36';

export const HEADER_PRESETS = Object.freeze([
  {
    id: 'cors',
    titleKey: 'presetCors',
    descriptionKey: 'presetCorsDesc',
    headers: [
      { name: 'Access-Control-Allow-Origin', value: '*', direction: 'response', operation: 'set' },
      {
        name: 'Access-Control-Allow-Methods',
        value: 'GET, POST, PUT, PATCH, DELETE, OPTIONS',
        direction: 'response',
        operation: 'set'
      },
      {
        name: 'Access-Control-Allow-Headers',
        value: 'Content-Type, Authorization, X-Requested-With',
        direction: 'response',
        operation: 'set'
      },
      { name: 'Access-Control-Max-Age', value: '86400', direction: 'response', operation: 'set' }
    ]
  },
  {
    id: 'auth',
    titleKey: 'presetAuth',
    descriptionKey: 'presetAuthDesc',
    headers: [
      {
        name: 'Authorization',
        value: 'Bearer <токен>',
        direction: 'request',
        operation: 'set'
      }
    ]
  },
  {
    id: 'cache-request',
    titleKey: 'presetCacheRequest',
    descriptionKey: 'presetCacheRequestDesc',
    headers: [
      { name: 'Cache-Control', value: 'no-cache', direction: 'request', operation: 'set' },
      { name: 'Pragma', value: 'no-cache', direction: 'request', operation: 'set' }
    ]
  },
  {
    id: 'cache-response',
    titleKey: 'presetCacheResponse',
    descriptionKey: 'presetCacheResponseDesc',
    headers: [
      {
        name: 'Cache-Control',
        value: 'no-store, no-cache, must-revalidate',
        direction: 'response',
        operation: 'set'
      },
      { name: 'Pragma', value: 'no-cache', direction: 'response', operation: 'set' },
      { name: 'Expires', value: '0', direction: 'response', operation: 'set' }
    ]
  },
  {
    id: 'user-agent',
    titleKey: 'presetUserAgent',
    descriptionKey: 'presetUserAgentDesc',
    headers: [
      { name: 'User-Agent', value: USER_AGENT, direction: 'request', operation: 'set' }
    ]
  }
]);

export function getHeaderPreset(id) {
  return HEADER_PRESETS.find(preset => preset.id === id) || null;
}

function isBlankHeader(header) {
  return !String(header?.name || '').trim()
    && !String(header?.value || '').trim()
    && !String(header?.note || '').trim();
}

export function applyHeaderPreset(headers = [], preset) {
  if (!preset || !Array.isArray(preset.headers)) return headers;
  const list = (headers || [])
    .filter(header => !isBlankHeader(header))
    .map(header => ({ ...header }));
  for (const source of preset.headers) {
    const direction = source.direction === 'response' ? 'response' : 'request';
    const name = String(source.name || '').trim();
    const index = list.findIndex(header =>
      String(header.name || '').trim().toLowerCase() === name.toLowerCase()
      && (header.direction === 'response' ? 'response' : 'request') === direction
    );
    const next = {
      name,
      value: String(source.value ?? ''),
      direction,
      operation: source.operation || 'set',
      enabled: true
    };
    if (index >= 0) {
      list[index] = { ...list[index], ...next };
    } else {
      list.push(next);
    }
  }
  return list;
}
