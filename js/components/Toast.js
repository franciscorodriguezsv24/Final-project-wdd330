/**
 * @file Toast — transient confirmations.
 *
 * The visual toast is aria-hidden and the message is routed through the a11y
 * announcer instead. A live region that also animates tends to be announced
 * twice or mid-transition; separating the two makes each one correct.
 */

import { el, icon } from '../utils/dom.js';
import { announce } from '../utils/a11y.js';
import { bus, TOPICS } from '../core/EventBus.js';

const HOLD_MS = 4000;

/** @returns {HTMLElement} */
function ensureRegion() {
  let region = document.querySelector('.toast-region');
  if (!region) {
    region = el('div', { class: 'toast-region', 'aria-hidden': 'true' });
    document.body.append(region);
  }
  return region;
}

/**
 * Show a toast.
 * @param {string} message
 * @param {{ variant?: 'default'|'success'|'error', duration?: number }} [options]
 */
export function toast(message, options = {}) {
  const { variant = 'default', duration = HOLD_MS } = options;
  const region = ensureRegion();

  const iconName = variant === 'success' ? 'check' : variant === 'error' ? 'alert' : 'info';

  const node = el(
    'div',
    { class: `toast${variant === 'default' ? '' : ` toast--${variant}`}`, role: 'presentation' },
    [icon(iconName), el('span', { text: message })]
  );

  region.append(node);
  announce(message, variant === 'error' ? 'assertive' : 'polite');

  const dismiss = () => {
    node.dataset.leaving = 'true';
    // Wait for the exit animation, but never leak the node if it never fires.
    const remove = () => node.remove();
    node.addEventListener('animationend', remove, { once: true });
    setTimeout(remove, 600);
  };

  const timer = setTimeout(dismiss, duration);
  node.addEventListener('click', () => {
    clearTimeout(timer);
    dismiss();
  });
}

/**
 * Let any module raise a toast without importing this one, by publishing on
 * the bus. Called once from main.js.
 */
export function initToastBridge() {
  bus.on(TOPICS.toast, (payload) => {
    if (typeof payload === 'string') toast(payload);
    else if (payload?.message) toast(payload.message, payload);
  });

  // Storage failures are the one error the user must always see.
  bus.on(TOPICS.storageError, (payload) => {
    toast(payload?.message ?? 'Could not save your changes.', { variant: 'error' });
  });
}
