/**
 * @file a11y.js — announcer, focus trap, focus restore.
 *
 * Built on day one rather than retrofitted in the final week, because the two
 * failure modes it prevents are exactly the ones that dynamically generated
 * content causes: content injected after load that a screen reader never
 * hears, and focus landing on <body> when a modal closes or a list re-renders.
 */

import { el } from './dom.js';

/** @type {HTMLElement|null} */
let politeRegion = null;
/** @type {HTMLElement|null} */
let assertiveRegion = null;

/**
 * Create the two live regions once, lazily, and keep them off-screen.
 * @param {'polite'|'assertive'} politeness
 * @returns {HTMLElement}
 */
function ensureRegion(politeness) {
  const existing = politeness === 'assertive' ? assertiveRegion : politeRegion;
  if (existing?.isConnected) return existing;

  const region = el('div', {
    class: 'visually-hidden',
    role: 'status',
    'aria-live': politeness,
    'aria-atomic': 'true',
  });
  document.body.append(region);

  if (politeness === 'assertive') assertiveRegion = region;
  else politeRegion = region;
  return region;
}

/**
 * Announce a message to assistive technology.
 *
 * The text is cleared first: repeating an identical string into a live region
 * is often not re-announced, and "3 events" following "3 events" is a real
 * case here (filter twice, same count).
 *
 * @param {string} message
 * @param {'polite'|'assertive'} [politeness]
 */
export function announce(message, politeness = 'polite') {
  if (!message) return;
  const region = ensureRegion(politeness);
  region.textContent = '';
  // A frame's gap is enough for the AT to register a change.
  requestAnimationFrame(() => {
    region.textContent = message;
  });
}

const FOCUSABLE = [
  'a[href]',
  'button:not([disabled])',
  'input:not([disabled]):not([type="hidden"])',
  'select:not([disabled])',
  'textarea:not([disabled])',
  '[tabindex]:not([tabindex="-1"])',
].join(',');

/**
 * Every focusable descendant that is actually visible.
 * @param {HTMLElement} container
 * @returns {HTMLElement[]}
 */
export function focusableWithin(container) {
  return [...container.querySelectorAll(FOCUSABLE)].filter(
    (node) => node.offsetParent !== null || node === document.activeElement
  );
}

/**
 * Trap Tab inside a container and restore focus to wherever it came from.
 *
 * @param {HTMLElement} container
 * @param {{ onEscape?: () => void, initialFocus?: HTMLElement }} [options]
 * @returns {() => void} release the trap and restore focus
 */
export function trapFocus(container, options = {}) {
  const previouslyFocused = document.activeElement;

  const first = options.initialFocus ?? focusableWithin(container)[0] ?? container;
  if (!options.initialFocus && first === container && !container.hasAttribute('tabindex')) {
    container.setAttribute('tabindex', '-1');
  }
  first.focus();

  /** @param {KeyboardEvent} event */
  const onKeydown = (event) => {
    if (event.key === 'Escape') {
      event.stopPropagation();
      options.onEscape?.();
      return;
    }
    if (event.key !== 'Tab') return;

    const focusable = focusableWithin(container);
    if (focusable.length === 0) {
      event.preventDefault();
      return;
    }

    const firstNode = focusable[0];
    const lastNode = focusable[focusable.length - 1];

    if (event.shiftKey && document.activeElement === firstNode) {
      event.preventDefault();
      lastNode.focus();
    } else if (!event.shiftKey && document.activeElement === lastNode) {
      event.preventDefault();
      firstNode.focus();
    }
  };

  container.addEventListener('keydown', onKeydown);

  return () => {
    container.removeEventListener('keydown', onKeydown);
    // Only restore if the caller has not already moved focus somewhere better.
    if (previouslyFocused instanceof HTMLElement && document.body.contains(previouslyFocused)) {
      previouslyFocused.focus();
    }
  };
}

/**
 * Move focus to a container after a re-render, without adding it to the tab
 * order permanently. Used when a filter replaces a whole results list.
 *
 * @param {HTMLElement} node
 */
export function focusProgrammatically(node) {
  if (!node) return;
  if (!node.hasAttribute('tabindex')) {
    node.setAttribute('tabindex', '-1');
    node.addEventListener('blur', () => node.removeAttribute('tabindex'), { once: true });
  }
  node.focus({ preventScroll: true });
}

/**
 * Whether the user has asked for reduced motion. Views consult this before
 * running anything JavaScript-driven; pure CSS animation is handled by the
 * media query in animations.css.
 * @returns {boolean}
 */
export function prefersReducedMotion() {
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}
