/**
 * Блок условий: сводка, строки условий, подсказки и тег состояния.
 */
import { t } from '../../../core/i18n.js';
import {
  normalizeRequestMatch,
  requestMatchMatchesUrl
} from '../../../core/conditions.js';
import { activeConditions } from '../state.js';

export function summaryText(app) {
  const active = activeConditions(app.currentSet?.conditions || []);
  if (!active.length) return t('allRequests');
  const first = String(active[0].expression).trim();
  return `${first}${active.length > 1 ? `  +${active.length - 1}` : ''}`;
}

export function conditionTag(app) {
  const ui = app.ui;
  const active = activeConditions(app.currentSet?.conditions || []);
  if (ui.paused) return `<span class="hk-tag hk-tag-paused">${t('tagPaused')}</span>`;
  if (!active.length) {
    return `<span class="hk-tag hk-tag-on"><i></i>${t('activeOnThisTab')}</span>`;
  }
  if (!app.currentTabUrl) {
    return `<span class="hk-tag hk-tag-off"><i></i>${t('notOnThisTab')}</span>`;
  }
  if (active
    .filter(condition => condition.effectiveType !== 'regex')
    .some(condition => requestMatchMatchesUrl(condition, app.currentTabUrl))) {
    return `<span class="hk-tag hk-tag-on"><i></i>${t('activeOnThisTab')}</span>`;
  }
  if (active.some(condition => condition.effectiveType === 'regex')) {
    // Точное совпадение по регулярке считает только отдельный worker, чтобы
    // не выполнять пользовательский шаблон в главном потоке.
    return `<span class="hk-tag hk-tag-on"><i></i>${t('activeWithRegex')}</span>`;
  }
  return `<span class="hk-tag hk-tag-off"><i></i>${t('notOnThisTab')}</span>`;
}

export function renderSummary(app) {
  return `
    <span class="hk-cond-label">${t('appliesTo')}</span>
    <span class="hk-cond-value">${app.escape(summaryText(app))}</span>
    ${conditionTag(app)}
  `;
}

function suggestions(app) {
  if (!app.currentTabUrl) return [];
  const items = [{
    id: 'host',
    label: t('currentHost'),
    value: app.currentTabHost
  }];
  if (app.currentTabRoot) {
    items.push({
      id: 'domain',
      label: t('domainAndSubdomains'),
      value: `*.${app.currentTabRoot}`
    });
  }
  items.push({
    id: 'prefix',
    label: t('currentUrlPrefix'),
    value: `${app.currentTabUrl}*`
  });
  return items;
}

function renderSuggestions(app) {
  const items = suggestions(app);
  if (!items.length) return '';
  return `
    <div class="hk-suggestions" role="group"
      aria-label="${app.escape(t('recommendedFilterValues'))}" hidden>
      <div class="hk-suggestions-title">${t('fromThisPage')}</div>
      ${items.map(item => `
        <button class="hk-suggestion" type="button" data-suggestion="${item.id}"
          title="${app.escape(item.value)}">
          <span class="hk-suggestion-value">${app.escape(item.value)}</span>
          <span class="hk-suggestion-label">${app.escape(item.label)}</span>
        </button>
      `).join('')}
    </div>
  `;
}

export function renderConditionRows(app) {
  const { currentSet: set, ui } = app;
  if (!set) return '';
  const testUrl = app.normalizedTestUrl(app.testValue);
  const showMarks = app.testerOpen
    && app.testSubmitted
    && !app.testPending
    && !app.testError
    && !!testUrl
    && activeConditions(set.conditions).length > 0;

  return set.conditions.map((condition, index) => {
    const expression = String(condition.expression || '');
    const normalized = normalizeRequestMatch(condition);
    const invalid = !!expression.trim() && !normalized.validation.valid;
    const errorId = `hk-condition-error-${index}`;
    const errorReason = invalid ? normalized.validation.reason : '';
    const matches = showMarks && app.testMatchedConditions.has(condition.id);
    const rowClass = showMarks
      ? ` ${matches ? 'is-match' : 'is-miss'}`
      : '';
    return `
      <div class="hk-condition-row${rowClass}" data-condition-id="${app.escape(condition.id)}">
        <input class="hk-condition-toggle" type="checkbox"
          ${condition.enabled !== false ? 'checked' : ''}
          aria-label="${app.escape(t('toggleCondition'))}" ${ui.paused ? 'disabled' : ''}>
        <input class="hk-input hk-condition-input" value="${app.escape(expression)}"
          placeholder="${app.escape(t('conditionPlaceholder'))}"
          aria-label="${app.escape(t('conditionLabel'))}"
          aria-invalid="${invalid}" aria-describedby="${errorId}"
          autocomplete="off" ${ui.paused ? 'disabled' : ''}>
        <button class="hk-remove hk-remove-condition" type="button"
          aria-label="${app.escape(t('deleteCondition'))}" title="${app.escape(t('delete'))}"
          ${ui.paused ? 'disabled' : ''}>${app.ICON.x}</button>
        <div class="hk-condition-error" id="${errorId}" ${errorReason ? '' : 'hidden'}>${
  app.escape(errorReason)
}</div>
        ${renderSuggestions(app)}
      </div>
    `;
  }).join('');
}
