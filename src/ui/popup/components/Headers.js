/**
 * Список заголовков текущего набора: строка, заметка, предупреждение о
 * переопределении.
 */
import { t } from '../../../core/i18n.js';
import { ValidationUtils } from '../../../core/validation.js';
import { ICON, findOverridingSet } from '../state.js';

export function renderHeaderRows(app) {
  const { currentSet: set, ui } = app;
  if (!set) return '';
  return set.headers.map((header, index) => {
    const overriding = findOverridingSet(app.sets, set.id, header);
    const invalidName = !!String(header.name || '').trim()
      && ValidationUtils.validateHeaderName(header.name).length > 0;
    return `
      <div class="hk-header-row${overriding ? ' is-overridden' : ''}"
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
        <button class="hk-remove hk-remove-header" type="button"
          aria-label="${app.escape(t('deleteHeader'))}" title="${app.escape(t('delete'))}"
          ${ui.paused ? 'disabled' : ''}>${ICON.x}</button>
        ${app.showNotes ? `<input class="hk-input hk-note" type="text"
          placeholder="${app.escape(t('addNote'))}"
          value="${app.escape(header.note || '')}"
          aria-label="${app.escape(t('noteForHeader', index + 1))}"
          ${ui.paused ? 'disabled' : ''}>` : ''}
        <div class="hk-override" ${overriding ? '' : 'hidden'}>${
  overriding ? app.escape(t('overriddenBy', overriding.name)) : ''
}</div>
      </div>
    `;
  }).join('');
}
