/**
 * Validation utilities.
 *
 * Тексты ошибок локализованы: их видит пользователь в попапе.
 */
import { t } from './i18n.js';

export class ValidationUtils {
  /**
   * Validate an HTTP header field name using the RFC token characters accepted
   * by Chrome's declarativeNetRequest API.
   */
  static validateHeaderName(name) {
    const value = String(name || '').trim();
    if (!value) return [t('headerNameRequired')];
    if (!/^[!#$%&'*+.^_`|~0-9A-Za-z-]+$/.test(value)) {
      return [t('headerNameInvalid')];
    }
    return [];
  }

  /**
   * Validate an HTTP header value: reject control characters (which would allow
   * header/CRLF injection) and values over the length limit.
   */
  static validateHeaderValue(value) {
    const errors = [];

    if (value === null || value === undefined) {
      errors.push(t('headerValueRequired'));
      return errors;
    }

    const stringValue = String(value);

    // Control characters are not allowed
    // eslint-disable-next-line no-control-regex -- intentional: reject control chars in header values
    const controlCharRegex = /[\x00-\x1F\x7F]/;
    if (controlCharRegex.test(stringValue)) {
      errors.push(t('headerValueControlChars'));
    }

    if (stringValue.length > 8192) {
      errors.push(t('headerValueTooLong'));
    }

    return errors;
  }
}
