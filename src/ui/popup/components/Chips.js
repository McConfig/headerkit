/**
 * Чипы наборов и меню действий над текущим набором.
 */
import { t } from '../../../core/i18n.js';
import { validHeaderCount } from '../state.js';

export function renderChips(app) {
  return app.sets.map(set => {
    const active = set.id === app.selectedSetId;
    const count = validHeaderCount(set);
    return `<button class="hk-chip${active ? ' is-active' : ''}${set.active ? ' is-on' : ''}"
      type="button" role="tab" aria-selected="${active}"
      data-set-id="${app.escape(set.id)}" title="${app.escape(set.name)}">
      <span class="hk-chip-dot"></span>
      <span class="hk-chip-name">${app.escape(set.name)}</span>
      ${count ? `<span class="hk-chip-count">${count}</span>` : ''}
    </button>`;
  }).join('');
}

export function renderSetMenu(app) {
  if (!app.menuOpen || !app.currentSet) return '';
  const canReorder = app.currentSet.headers.length > 1 && !app.ui.paused;
  return `
    <div class="hk-menu-head">${t('setMenuHeading')}</div>
    <button class="hk-menu-item hk-rename-set" type="button">${app.escape(t('rename'))}</button>
    <button class="hk-menu-item hk-duplicate-set" type="button">${app.escape(t('duplicate'))}</button>
    <button class="hk-menu-item hk-reorder-set" type="button" ${canReorder ? '' : 'disabled'}>
      ${app.escape(t('reorderHeadersAction'))}
    </button>
    <button class="hk-menu-item is-danger hk-delete-set" type="button">${app.escape(t('delete'))}</button>
    <div class="hk-menu-sep"></div>
    <button class="hk-menu-item hk-export-all-sets" type="button">${app.escape(t('exportAllSets'))}</button>
    ${app.canUndoImport ? `<button class="hk-menu-item hk-undo-import" type="button">${app.escape(t('undoImport'))}</button>` : ''}
    <div class="hk-menu-sep"></div>
    <div class="hk-menu-head">${t('displayHeading')}</div>
    <button class="hk-menu-item hk-toggle-notes" type="button"
      role="menuitemcheckbox" aria-checked="${app.showNotes}">
      <span>${app.escape(t('showNotes'))}</span>
      <span class="hk-menu-check">${app.showNotes ? '&#10003;' : ''}</span>
    </button>
    ${app.notesError ? `<p class="hk-condition-error">${app.escape(app.notesError)}</p>` : ''}
  `;
}
