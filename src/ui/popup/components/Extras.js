/**
 * Разделы редиректов, Cookie и CSP в попапе.
 */
import { t } from '../../../core/i18n.js';
import {
  COOKIE_SAME_SITE,
  normalizeCookie,
  validateCookie
} from '../../../core/cookies.js';
import {
  CSP_DIRECTIVES,
  buildCspValue,
  normalizeCsp,
  validateCsp
} from '../../../core/csp.js';
import { normalizeRedirect, validateRedirect } from '../../../core/redirects.js';
import {
  HTTP_METHODS,
  RESOURCE_TYPES,
  normalizeRequestMatch
} from '../../../core/conditions.js';
import { operationOptions } from './Headers.js';

function conditionExpression(condition) {
  const normalized = normalizeRequestMatch(condition || {});
  return String(normalized.expression || '');
}

function renderNote(app, item, field, label, paused) {
  if (!app.showNotes) return '';
  return `<input class="hk-input hk-item-note" type="text" data-field="${field}"
    placeholder="${app.escape(t('addNote'))}" value="${app.escape(item.note || '')}"
    aria-label="${app.escape(label)}" ${paused ? 'disabled' : ''}>`;
}

function renderConditionField(app, item, paused, placeholder) {
  const normalized = normalizeRequestMatch(item.condition || {});
  const invalid = !!String(normalized.expression || '').trim()
    && !normalized.validation.valid;
  return `<input class="hk-input hk-item-condition" data-field="condition"
    value="${app.escape(conditionExpression(item.condition))}"
    placeholder="${app.escape(placeholder)}"
    aria-label="${app.escape(t('conditionLabel'))}"
    aria-describedby="hk-item-error-${app.escape(item.id)}"
    aria-invalid="${invalid}" autocomplete="off" ${paused ? 'disabled' : ''}>`;
}

function renderItemError(id, error) {
  return `<div class="hk-item-error" id="hk-item-error-${id}" ${error ? '' : 'hidden'}>${error}</div>`;
}

function renderConditionConstraints(app, item, paused) {
  const normalized = normalizeRequestMatch(item.condition || {});
  const disabled = paused ? 'disabled' : '';
  const partyOptions = [
    ['any', t('partyAny')],
    ['first', t('partyFirst')],
    ['third', t('partyThird')]
  ].map(([value, label]) =>
    `<option value="${value}" ${normalized.party === value ? 'selected' : ''}>${app.escape(label)}</option>`
  ).join('');
  return `
    <details class="hk-item-constraints">
      <summary>${app.escape(t('itemConstraintsToggle'))}</summary>
      <div class="hk-item-constraint-grid">
        <label class="hk-field"><span>${app.escape(t('methodsLabel'))}</span>
          <input class="hk-input" data-field="methods"
            value="${app.escape(normalized.methods.join(', '))}"
            placeholder="${app.escape(HTTP_METHODS.join(', '))}" ${disabled}>
        </label>
        <label class="hk-field"><span>${app.escape(t('resourceTypesLabel'))}</span>
          <input class="hk-input" data-field="resourceTypes"
            value="${app.escape(normalized.resourceTypes.join(', '))}"
            placeholder="${app.escape(RESOURCE_TYPES.slice(0, 4).join(', '))}" ${disabled}>
        </label>
        <label class="hk-field"><span>${app.escape(t('partyLabel'))}</span>
          <select class="hk-input" data-field="party" ${disabled}>${partyOptions}</select>
        </label>
        <label class="hk-field"><span>${app.escape(t('excludedDomainsLabel'))}</span>
          <input class="hk-input" data-field="excludedDomains"
            value="${app.escape(normalized.excludedDomains.join(', '))}"
            placeholder="${app.escape(t('excludedDomainsPlaceholder'))}" ${disabled}>
        </label>
      </div>
    </details>
  `;
}

export function renderRedirectRows(app) {
  const set = app.currentSet;
  const paused = app.ui.paused;
  const items = set?.redirects || [];
  if (!items.length) {
    return `<div class="hk-extras-empty">${app.escape(t('redirectsEmpty'))}</div>`;
  }
  return items.map((item, index) => {
    const redirect = normalizeRedirect(item);
    const error = validateRedirect(redirect);
    return `
      <div class="hk-item-row hk-redirect-row${error ? ' is-invalid' : ''}"
        data-redirect-id="${app.escape(redirect.id)}" data-index="${index}">
        <div class="hk-item-head">
          <input type="checkbox" class="hk-toggle hk-item-enabled${paused ? '' : ''}"
            data-field="enabled" ${redirect.enabled !== false ? 'checked' : ''}
            aria-label="${app.escape(t('toggleRedirect'))}" ${paused ? 'disabled' : ''}>
          <span class="hk-item-title">${app.escape(t('tabRedirects'))} ${index + 1}</span>
          <button class="hk-remove hk-remove-redirect" type="button"
            aria-label="${app.escape(t('deleteRedirect'))}" title="${app.escape(t('delete'))}"
            ${paused ? 'disabled' : ''}>${app.ICON.trash}</button>
        </div>
        ${renderConditionField(app, redirect, paused, t('redirectConditionPlaceholder'))}
        ${renderConditionConstraints(app, redirect, paused)}
        <input class="hk-input hk-redirect-target" data-field="target"
          value="${app.escape(redirect.target)}"
          placeholder="${app.escape(t('redirectTargetPlaceholder'))}"
          aria-label="${app.escape(t('redirectTargetLabel'))}"
          aria-describedby="hk-item-error-${app.escape(redirect.id)}"
          aria-invalid="${error ? 'true' : 'false'}" autocomplete="off"
          ${paused ? 'disabled' : ''}>
        ${renderNote(app, redirect, 'note', t('redirectNote'), paused)}
        ${renderItemError(app.escape(redirect.id), app.escape(error))}
      </div>
    `;
  }).join('');
}

function sameSiteOptions(current) {
  return COOKIE_SAME_SITE.map(value => {
    const label = value || t('cookieSameSiteDefault');
    return `<option value="${value}" ${current === value ? 'selected' : ''}>${appEscape(label)}</option>`;
  }).join('');
}

// Небольшая обёртка, чтобы не тащить app в вспомогательную функцию.
function appEscape(value) {
  return String(value ?? '').replace(/[&<>"']/g, character => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    '\'': '&#39;'
  })[character]);
}

function renderCookieRow(app, item, index) {
  const paused = app.ui.paused;
  const cookie = normalizeCookie(item);
  const error = validateCookie(cookie);
  const disabled = paused ? 'disabled' : '';
  const directionOptions = `
    <option value="request" ${cookie.direction === 'request' ? 'selected' : ''}>${app.escape(t('cookieRequestDirection'))}</option>
    <option value="response" ${cookie.direction === 'response' ? 'selected' : ''}>${app.escape(t('cookieResponseDirection'))}</option>
  `;
  const attrs = cookie.direction === 'response'
    ? `
      <div class="hk-cookie-attrs">
        <label class="hk-field"><span>${t('cookieDomainLabel')}</span>
          <input class="hk-input" data-field="domain" value="${app.escape(cookie.domain)}" ${disabled}></label>
        <label class="hk-field"><span>${t('cookiePathLabel')}</span>
          <input class="hk-input" data-field="path" value="${app.escape(cookie.path)}" ${disabled}></label>
        <label class="hk-field"><span>${t('cookieExpiresLabel')}</span>
          <input class="hk-input" data-field="expires" value="${app.escape(cookie.expires)}" ${disabled}></label>
        <label class="hk-field"><span>${t('cookieMaxAgeLabel')}</span>
          <input class="hk-input" data-field="maxAge" value="${app.escape(cookie.maxAge)}" ${disabled}></label>
        <label class="hk-field"><span>${t('cookieSameSiteLabel')}</span>
          <select class="hk-input" data-field="sameSite" ${disabled}>${sameSiteOptions(cookie.sameSite)}</select></label>
        <div class="hk-cookie-flags">
          <label><input type="checkbox" data-field="secure" ${cookie.secure ? 'checked' : ''} ${disabled}> ${t('cookieSecureLabel')}</label>
          <label><input type="checkbox" data-field="httpOnly" ${cookie.httpOnly ? 'checked' : ''} ${disabled}> ${t('cookieHttpOnlyLabel')}</label>
          <label><input type="checkbox" data-field="partitioned" ${cookie.partitioned ? 'checked' : ''} ${disabled}> ${t('cookiePartitionedLabel')}</label>
        </div>
      </div>
    ` : '';
  const remove = cookie.operation === 'remove';
  return `
    <div class="hk-item-row hk-cookie-row${error ? ' is-invalid' : ''}"
      data-cookie-id="${app.escape(cookie.id)}" data-index="${index}">
      <div class="hk-item-head">
        <input type="checkbox" class="hk-toggle hk-item-enabled" data-field="enabled"
          ${cookie.enabled !== false ? 'checked' : ''}
          aria-label="${app.escape(t('toggleCookie'))}" ${disabled}>
        <span class="hk-item-title">${app.escape(t('tabCookies'))} ${index + 1}</span>
        <button class="hk-remove hk-remove-cookie" type="button"
          aria-label="${app.escape(t('deleteCookie'))}" title="${app.escape(t('delete'))}"
          ${disabled}>${app.ICON.trash}</button>
      </div>
      <div class="hk-cookie-main">
        <select class="hk-input hk-cookie-direction" data-field="direction"
          aria-label="${app.escape(t('directionLabel'))}" ${disabled}>${directionOptions}</select>
        <select class="hk-input hk-cookie-operation" data-field="operation"
          aria-label="${app.escape(t('operationLabel'))}" ${disabled}>${operationOptions(cookie.operation)}</select>
      </div>
      ${remove
    ? `<div class="hk-extras-hint">${app.escape(t('cookieRemoveHint'))}</div>`
    : `<div class="hk-cookie-main">
          <input class="hk-input hk-cookie-name" data-field="name"
            value="${app.escape(cookie.name)}" placeholder="${app.escape(t('cookieNameLabel'))}"
            aria-label="${app.escape(t('cookieNameLabel'))}"
            aria-invalid="${!!cookie.name && !!error}" ${disabled}>
          <input class="hk-input hk-cookie-value" data-field="value"
            value="${app.escape(cookie.value)}" placeholder="${app.escape(t('cookieValueLabel'))}"
            aria-label="${app.escape(t('cookieValueLabel'))}" ${disabled}>
        </div>
        ${attrs}`}
      ${renderConditionField(app, cookie, paused, t('cookieConditionPlaceholder'))}
      ${renderConditionConstraints(app, cookie, paused)}
      ${renderNote(app, cookie, 'note', t('cookieNote'), paused)}
      ${renderItemError(app.escape(cookie.id), app.escape(remove ? '' : error))}
    </div>
  `;
}

export function renderCookieRows(app) {
  const items = app.currentSet?.cookies || [];
  if (!items.length) {
    return `<div class="hk-extras-empty">${app.escape(t('cookiesEmpty'))}</div>`;
  }
  return items.map((item, index) => renderCookieRow(app, item, index)).join('');
}

function renderCspRow(app, item, index) {
  const paused = app.ui.paused;
  const rule = normalizeCsp(item);
  const error = validateCsp(rule);
  const disabled = paused ? 'disabled' : '';
  const directiveFields = CSP_DIRECTIVES.map(name => `
    <label class="hk-csp-directive-field">
      <span>${name}</span>
      <input class="hk-input hk-csp-directive" data-field="directive:${name}"
        value="${app.escape(rule.directives[name] || '')}" ${disabled}>
    </label>
  `).join('');
  const preview = buildCspValue(rule);
  return `
    <div class="hk-item-row hk-csp-row${error ? ' is-invalid' : ''}"
      data-csp-id="${app.escape(rule.id)}" data-index="${index}">
      <div class="hk-item-head">
        <input type="checkbox" class="hk-toggle hk-item-enabled" data-field="enabled"
          ${rule.enabled !== false ? 'checked' : ''}
          aria-label="${app.escape(t('toggleCsp'))}" ${disabled}>
        <span class="hk-item-title">CSP ${index + 1}</span>
        <select class="hk-input hk-csp-mode" data-field="mode"
          aria-label="${app.escape(t('cspModeLabel'))}" ${disabled}>
          <option value="enforce" ${rule.mode === 'enforce' ? 'selected' : ''}>${app.escape(t('cspModeEnforce'))}</option>
          <option value="reportOnly" ${rule.mode === 'reportOnly' ? 'selected' : ''}>${app.escape(t('cspModeReportOnly'))}</option>
        </select>
        <button class="hk-remove hk-remove-csp" type="button"
          aria-label="${app.escape(t('deleteCsp'))}" title="${app.escape(t('delete'))}"
          ${disabled}>${app.ICON.trash}</button>
      </div>
      <div class="hk-csp-grid">${directiveFields}</div>
      <label class="hk-field"><span>${app.escape(t('cspExtraLabel'))}</span>
        <textarea class="hk-input hk-csp-extra" data-field="extra" rows="2"
          placeholder="${app.escape(t('cspExtraPlaceholder'))}" ${disabled}>${app.escape(rule.extra)}</textarea>
      </label>
      ${renderConditionField(app, rule, paused, t('cspConditionPlaceholder'))}
      ${renderConditionConstraints(app, rule, paused)}
      ${renderNote(app, rule, 'note', t('cspNote'), paused)}
      <div class="hk-csp-preview">
        <span class="hk-csp-preview-label">${app.escape(t('cspPreviewLabel'))}</span>
        <code class="hk-csp-preview-value">${app.escape(preview)}</code>
      </div>
      ${renderItemError(app.escape(rule.id), app.escape(error))}
    </div>
  `;
}

export function renderCspRows(app) {
  const items = app.currentSet?.csp || [];
  if (!items.length) {
    return `<div class="hk-extras-empty">${app.escape(t('cspEmptyList'))}</div>`;
  }
  return items.map((item, index) => renderCspRow(app, item, index)).join('');
}
