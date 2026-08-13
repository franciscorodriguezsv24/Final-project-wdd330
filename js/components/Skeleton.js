/**
 * @file Skeleton — loading placeholders.
 *
 * Every network-backed block in the app has one, so a slow connection shows
 * the shape of what is coming rather than a blank space that looks broken.
 */

import { el } from '../utils/dom.js';

/**
 * @param {{ width?: string, height?: string, radius?: string }} [options]
 * @returns {HTMLElement}
 */
export function skeletonLine(options = {}) {
  return el('div', {
    class: 'skeleton',
    'aria-hidden': 'true',
    style: {
      width: options.width ?? '100%',
      height: options.height ?? '0.875rem',
      borderRadius: options.radius ?? 'var(--radius-pill)',
    },
  });
}

/** @returns {HTMLElement} */
export function skeletonCard() {
  return el('li', { class: 'skeleton-card', 'aria-hidden': 'true' }, [
    el('div', { class: 'skeleton skeleton-card__media' }),
    el('div', { class: 'skeleton-card__body' }, [
      skeletonLine({ width: '35%', height: '0.75rem' }),
      skeletonLine({ width: '80%', height: '1.25rem' }),
      skeletonLine({ width: '60%' }),
      skeletonLine({ width: '100%', height: '0.625rem' }),
    ]),
  ]);
}

/**
 * A grid of placeholder cards, matched to the real grid's markup so the
 * layout does not shift when the real content replaces it.
 * @param {number} [count]
 * @returns {HTMLElement[]}
 */
export function skeletonCards(count = 6) {
  return Array.from({ length: count }, skeletonCard);
}

/** @returns {HTMLElement} */
export function skeletonWeather() {
  return el('div', { class: 'weather', 'aria-hidden': 'true' }, [
    skeletonLine({ width: '4rem', height: '2.5rem', radius: 'var(--radius-input)' }),
    el('div', { class: 'stack', style: { flex: '1' } }, [
      skeletonLine({ width: '70%' }),
      skeletonLine({ width: '45%' }),
    ]),
  ]);
}

/** @returns {HTMLElement} */
export function skeletonMap() {
  return el('div', {
    class: 'skeleton',
    'aria-hidden': 'true',
    style: { width: '100%', aspectRatio: '16 / 10', borderRadius: 'var(--radius-card)' },
  });
}
