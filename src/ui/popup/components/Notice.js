/**
 * Плашка состояния над списком: пауза и предупреждение.
 */
import { t } from '../../../core/i18n.js';
import { hasEffectiveHeaders } from '../state.js';

export function noticeText(app) {
  if (!app.ui.paused) return '';
  const otherActive = app.sets.filter(set =>
    set.id !== app.currentSet?.id
    && set.active === true
    && hasEffectiveHeaders(set.headers || [])
  ).length;
  return otherActive
    ? `${t('pausedStrong')} ${t('pausedOtherProfiles', otherActive)}`
    : `${t('pausedStrong')} ${t('pausedNoApply')}`;
}
