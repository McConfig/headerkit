/**
 * Список заголовков текущего набора: строка, заметка, предупреждение о
 * переопределении.
 */
import { t } from '../../../core/i18n.js';
import { ValidationUtils } from '../../../core/validation.js';
import {
  HEADER_OPERATIONS,
  headerOperationError,
  normalizeHeaderOperation
} from '../../../core/operations.js';
import { ICON, findOverridingSet } from '../state.js';
import { hasDynamicValue, resolveDynamicValue } from '../../../core/dynamicValues.js';

const OPERATION_KEYS = {
  set: 'operationSet',
  append: 'operationAppend',
  remove: 'operationRemove'
};

export function operationOptions(value) {
  const current = normalizeHeaderOperation(value);
  return HEADER_OPERATIONS.map(operation =>
    `<option value="${operation}" ${operation === current ? 'selected' : ''}>${t(OPERATION_KEYS[operation])}</option>`
  ).join('');
}

export function renderHeaderRows(app) {
  const { currentSet: set, ui } = app;
  if (!set) return '';
  return set.headers.map((header, index) => {
    const overriding = findOverridingSet(app.sets, set.id, header);
    const invalidName = !!String(header.name || '').trim()
      && ValidationUtils.validateHeaderName(header.name).length > 0;
    const operationError = headerOperationError(
      header.direction,
      header.operation,
      header.name
    );
    const direction = header.direction === 'response' ? 'response' : 'request';
    const expanded = app.expandedHeaders?.has(header.id);
    const hasDynamic = expanded
      && header.operation !== 'remove'
      && hasDynamicValue(header.value);
    const dynamicBlock = expanded
      ? `
        <div class="hk-header-dynamic" ${hasDynamic ? '' : 'hidden'}>
          <span class="hk-dynamic-label">${app.escape(t('dynamicPreview'))}:</span>
          <code class="hk-dynamic-value">${app.escape(hasDynamic ? resolveDynamicValue(header.value) : '')}</code>
          <button class="hk-link hk-refresh-dynamic" type="button"
            ${hasDynamic ? '' : 'hidden'}
            ${ui.paused ? 'disabled' : ''}>${app.escape(t('refreshDynamic'))}</button>
        </div>
      `
      : '';
    return `
      <div class="hk-header-row${overriding ? ' is-overridden' : ''}${operationError ? ' is-invalid-op' : ''}${expanded ? '' : ' is-collapsed'}${(overriding || operationError) ? ' has-message' : ''}"
        data-header-id="${app.escape(header.id)}" data-index="${index}">
        ${app.reordering ? `<button class="hk-header-grip" type="button"
          aria-label="${app.escape(t('moveHeader', index + 1))}"
          title="${app.escape(t('dragReorderHint'))}"
          ${ui.paused ? 'disabled' : ''}>${ICON.grip}</button>` : ''}
        <input type="checkbox" class="hk-toggle" ${header.enabled !== false ? 'checked' : ''}
          aria-label="${app.escape(t('toggleHeader'))}" ${ui.paused ? 'disabled' : ''}>
        <input class="hk-input hk-name" placeholder="${app.escape(t('headerNamePlaceholder'))}"
          value="${app.escape(header.name)}" aria-label="${app.escape(t('headerNameLabel'))}"
          aria-invalid="${invalidName}" ${ui.paused ? 'disabled' : ''}>
        <input class="hk-input hk-value" placeholder="${app.escape(t('headerValuePlaceholder'))}"
          value="${app.escape(header.value)}" aria-label="${app.escape(t('headerValueLabel'))}"
          ${ui.paused ? 'disabled' : ''}>
        <button class="hk-header-expand" type="button"
          aria-label="${app.escape(t('expandHeader'))}" title="${app.escape(t('expandHeaderHint'))}"
          aria-expanded="${expanded ? 'true' : 'false'}"
          aria-controls="hk-header-meta-${app.escape(header.id)}"
          ${ui.paused ? 'disabled' : ''}>${ICON.expand}</button>
        <button class="hk-remove hk-remove-header" type="button"
          aria-label="${app.escape(t('deleteHeader'))}" title="${app.escape(t('delete'))}"
          ${ui.paused ? 'disabled' : ''}>${ICON.trash}</button>
        <div class="hk-header-meta" id="hk-header-meta-${app.escape(header.id)}" ${expanded ? '' : 'hidden'}>
          <select class="hk-input hk-select hk-direction"
            aria-label="${app.escape(t('directionLabel'))}" title="${app.escape(t('directionLabel'))}"
            ${ui.paused ? 'disabled' : ''}>
            <option value="request" ${direction === 'request' ? 'selected' : ''}>${t('requestDirection')}</option>
            <option value="response" ${direction === 'response' ? 'selected' : ''}>${t('responseDirection')}</option>
          </select>
          <select class="hk-input hk-select hk-operation"
            aria-label="${app.escape(t('operationLabel'))}" title="${app.escape(t('operationLabel'))}"
            ${ui.paused ? 'disabled' : ''}>${operationOptions(header.operation)}</select>
        </div>
        ${dynamicBlock}
        ${app.showNotes ? `<input class="hk-input hk-note" type="text"
          placeholder="${app.escape(t('addNote'))}"
          value="${app.escape(header.note || '')}"
          aria-label="${app.escape(t('noteForHeader', index + 1))}"
          ${ui.paused ? 'disabled' : ''}>` : ''}
        <div class="hk-header-messages">
          <div class="hk-override" ${overriding ? '' : 'hidden'}>${
  overriding ? app.escape(t('overriddenBy', overriding.name)) : ''
}</div>
          <div class="hk-op-error" ${operationError ? '' : 'hidden'}>${app.escape(operationError)}</div>
        </div>
      </div>
    `;
  }).join('');
}
