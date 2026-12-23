/**
 * Блок условий: сводка, строки условий, подсказки и тег состояния.
 */
import { t } from '../../../core/i18n.js';
import {
  HTTP_METHODS,
  isValidExcludedDomain,
  normalizeRequestMatch,
  requestMatchMatchesUrl,
  RESOURCE_TYPES
} from '../../../core/conditions.js';
import { activeConditions } from '../state.js';

const RESOURCE_TYPE_KEYS = {
  main_frame: 'resourceMainFrame',
  sub_frame: 'resourceSubFrame',
  stylesheet: 'resourceStylesheet',
  script: 'resourceScript',
  image: 'resourceImage',
  font: 'resourceFont',
  object: 'resourceObject',
  xmlhttprequest: 'resourceXmlhttprequest',
  ping: 'resourcePing',
  csp_report: 'resourceCspReport',
  media: 'resourceMedia',
  websocket: 'resourceWebsocket',
  other: 'resourceOther'
};

export function resourceTypeLabel(type) {
  return t(RESOURCE_TYPE_KEYS[type] || type);
}

export function constraintParts(condition) {
  const normalized = normalizeRequestMatch(condition);
  const parts = [];
  if (normalized.methods.length) parts.push(normalized.methods.join(', '));
  if (normalized.resourceTypes.length) {
    parts.push(normalized.resourceTypes.map(resourceTypeLabel).join(', '));
  }
  if (normalized.party === 'first') parts.push(t('partyFirst'));
  if (normalized.party === 'third') parts.push(t('partyThird'));
  if (normalized.excludedDomains.length) {
    parts.push(`${t('excludedShort')}: ${normalized.excludedDomains.join(', ')}`);
  }
  return parts;
}

export function conditionLabel(condition) {
  const normalized = normalizeRequestMatch(condition);
  const expression = String(normalized.expression || '').trim();
  const parts = constraintParts(normalized);
  const base = expression || t('allRequests');
  return parts.length ? `${base} (${parts.join(' · ')})` : base;
}

export function summaryText(app) {
  const active = activeConditions(app.currentSet?.conditions || []);
  if (!active.length) return t('allRequests');
  const first = conditionLabel(active[0]);
  return `${first}${active.length > 1 ? `  +${active.length - 1}` : ''}`;
}

function tabRequest(app) {
  return {
    method: 'GET',
    resourceType: 'main_frame',
    initiatorUrl: app.currentTabUrl
  };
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
    .some(condition =>
      requestMatchMatchesUrl(condition, app.currentTabUrl, tabRequest(app))
    )) {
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

function renderConstraints(app, condition, normalized, index, paused) {
  const disabled = paused ? 'disabled' : '';
  const methods = HTTP_METHODS.map(method => `
    <label class="hk-constraint-option">
      <input type="checkbox" class="hk-method-check" value="${method}"
        ${normalized.methods.includes(method) ? 'checked' : ''} ${disabled}>
      <span>${method}</span>
    </label>
  `).join('');
  const resourceTypes = RESOURCE_TYPES.map(type => `
    <label class="hk-constraint-option">
      <input type="checkbox" class="hk-resource-check" value="${type}"
        ${normalized.resourceTypes.includes(type) ? 'checked' : ''} ${disabled}>
      <span>${app.escape(resourceTypeLabel(type))}</span>
    </label>
  `).join('');
  const partyOptions = [
    ['any', t('partyAny')],
    ['first', t('partyFirst')],
    ['third', t('partyThird')]
  ].map(([value, label]) => `
    <option value="${value}" ${normalized.party === value ? 'selected' : ''}>${app.escape(label)}</option>
  `).join('');
  const parts = constraintParts(normalized);
  const summary = parts.length
    ? `${t('constraintsToggle')}: ${app.escape(parts.join(' · '))}`
    : t('constraintsToggle');
  const open = app.expandedConditions?.has(condition.id) ? 'open' : '';
  const excludedId = `hk-condition-excluded-${index}`;
  return `
    <details class="hk-condition-extra" ${open}>
      <summary class="hk-condition-extra-summary">${summary}</summary>
      <div class="hk-constraint-group">
        <div class="hk-constraint-title">${t('methodsLabel')}</div>
        <div class="hk-constraint-options">${methods}</div>
      </div>
      <div class="hk-constraint-group">
        <div class="hk-constraint-title">${t('resourceTypesLabel')}</div>
        <div class="hk-constraint-options">${resourceTypes}</div>
      </div>
      <div class="hk-constraint-group">
        <label class="hk-constraint-title" for="hk-condition-party-${index}">${t('partyLabel')}</label>
        <select id="hk-condition-party-${index}" class="hk-input hk-condition-party" ${disabled}>
          ${partyOptions}
        </select>
      </div>
      <div class="hk-constraint-group">
        <label class="hk-constraint-title" for="${excludedId}">${t('excludedDomainsLabel')}</label>
        <input id="${excludedId}" class="hk-input hk-condition-excluded"
          value="${app.escape(normalized.excludedDomains.join(', '))}"
          placeholder="${app.escape(t('excludedDomainsPlaceholder'))}"
          aria-invalid="${normalized.excludedDomains.some(domain => !isValidExcludedDomain(domain)) ? 'true' : 'false'}"
          autocomplete="off" ${disabled}>
        <span class="hk-constraint-hint">${t('excludedDomainsHint')}</span>
      </div>
    </details>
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
    const invalid = !normalized.validation.valid;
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
          aria-invalid="${!!expression.trim() && invalid ? 'true' : 'false'}"
          aria-describedby="${errorId}"
          autocomplete="off" ${ui.paused ? 'disabled' : ''}>
        <button class="hk-remove hk-remove-condition" type="button"
          aria-label="${app.escape(t('deleteCondition'))}" title="${app.escape(t('delete'))}"
          ${ui.paused ? 'disabled' : ''}>${app.ICON.trash}</button>
        <div class="hk-condition-error" id="${errorId}" ${errorReason ? '' : 'hidden'}>${
  app.escape(errorReason)
}</div>
        ${renderConstraints(app, condition, normalized, index, ui.paused)}
        ${renderSuggestions(app)}
      </div>
    `;
  }).join('');
}
