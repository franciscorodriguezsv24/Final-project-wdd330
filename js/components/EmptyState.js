/**
 * @file EmptyState — designed empty, no-results and error states.
 *
 * Three distinct states rather than one, because "you have not made an event
 * yet" and "your filter matched nothing" call for completely different next
 * actions, and neither is an error.
 */

import { el, icon } from '../utils/dom.js';
import { t } from '../utils/i18n.js';

/**
 * @param {object} config
 * @param {string} config.icon
 * @param {string} config.title
 * @param {string} [config.message]
 * @param {{ label: string, href?: string, onClick?: () => void }} [config.action]
 * @param {string} [config.variant]
 * @returns {HTMLElement}
 */
export function emptyState(config) {
  const action = config.action
    ? config.action.href
      ? el('a', { class: 'btn btn--accent', href: config.action.href, text: config.action.label })
      : el('button', {
          class: 'btn btn--accent',
          type: 'button',
          text: config.action.label,
          onClick: config.action.onClick,
        })
    : null;

  return el(
    'div',
    { class: `state${config.variant ? ` state--${config.variant}` : ''}`, role: 'status' },
    [
      icon(config.icon, { className: 'icon' }),
      el('h2', { text: config.title }),
      config.message ? el('p', { text: config.message }) : null,
      action,
    ]
  );
}

/** Nothing has ever been created. @returns {HTMLElement} */
export function noEventsYet() {
  return emptyState({
    icon: 'calendar',
    title: t('empty.noEvents.title'),
    message: t('empty.noEvents.message'),
    action: { label: t('action.createFirst'), href: 'new-event.html' },
  });
}

/**
 * A filter matched nothing. The action clears the filter rather than sending
 * the user off to create something.
 * @param {() => void} onClear
 * @returns {HTMLElement}
 */
export function noResults(onClear) {
  return emptyState({
    icon: 'search',
    title: t('empty.noResults.title'),
    message: t('empty.noResults.message'),
    action: { label: t('action.clearFilters'), onClick: onClear },
  });
}

/**
 * A network-backed block failed. Always offers a retry, and never a blank box.
 * @param {object} config
 * @param {string} [config.message]
 * @param {() => void} [config.onRetry]
 * @returns {HTMLElement}
 */
export function errorState(config = {}) {
  return emptyState({
    icon: 'alert',
    title: t('error.title'),
    message: config.message ?? t('error.generic'),
    action: config.onRetry ? { label: t('action.retry'), onClick: config.onRetry } : undefined,
    variant: 'error',
  });
}

/**
 * A compact inline failure for a small block such as the weather strip, where
 * a full-height empty state would dominate the page.
 * @param {string} message
 * @param {() => void} [onRetry]
 * @returns {HTMLElement}
 */
export function inlineError(message, onRetry) {
  return el('div', { class: 'notice notice--warning', role: 'status' }, [
    icon('alert'),
    el('div', {}, [
      el('p', { text: message }),
      onRetry
        ? el('button', {
            class: 'btn btn--ghost btn--sm',
            type: 'button',
            text: t('action.retry'),
            onClick: onRetry,
          })
        : null,
    ]),
  ]);
}
