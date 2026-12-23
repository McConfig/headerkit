import { t } from './i18n.js';

export const HEADER_OPERATIONS = Object.freeze(['set', 'append', 'remove']);

// Chrome разрешает append для request-заголовков только из этого списка
// (case-sensitive имена в API, сравниваем без учёта регистра).
export const APPENDABLE_REQUEST_HEADERS = Object.freeze([
  'accept',
  'accept-encoding',
  'accept-language',
  'access-control-request-headers',
  'cache-control',
  'connection',
  'content-language',
  'cookie',
  'forwarded',
  'if-match',
  'if-none-match',
  'keep-alive',
  'range',
  'te',
  'trailer',
  'transfer-encoding',
  'upgrade',
  'user-agent',
  'via',
  'want-digest',
  'x-forwarded-for'
]);

const APPENDABLE_SET = new Set(APPENDABLE_REQUEST_HEADERS);

export function normalizeHeaderOperation(value) {
  return HEADER_OPERATIONS.includes(value) ? value : 'set';
}

export function isHeaderAppendSupported(direction, name) {
  if (direction === 'response') return true;
  return APPENDABLE_SET.has(String(name || '').trim().toLowerCase());
}

export function headerOperationError(direction, operation, name) {
  if (operation !== 'append') return '';
  if (!String(name || '').trim()) return '';
  if (isHeaderAppendSupported(direction, name)) return '';
  return t('appendUnsupportedHeader', name);
}
