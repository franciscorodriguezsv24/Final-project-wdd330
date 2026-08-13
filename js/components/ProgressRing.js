/**
 * @file ProgressRing — the SVG coverage ring above the assignment board.
 *
 * Answers "are we ready?" in one glance. Drawn with stroke-dasharray and
 * animated by moving stroke-dashoffset, which is a compositor-friendly
 * property, unlike animating an arc path.
 */

import { el } from '../utils/dom.js';
import { percent } from '../utils/format.js';
import { getLang } from '../utils/i18n.js';
import { prefersReducedMotion } from '../utils/a11y.js';

const SVG_NS = 'http://www.w3.org/2000/svg';
const RADIUS = 45;
const CIRCUMFERENCE = 2 * Math.PI * RADIUS;

export class ProgressRing {
  /**
   * @param {{ ratio?: number, label?: string, caption?: string }} [state]
   */
  constructor(state = {}) {
    this.ratio = 0;

    const svg = document.createElementNS(SVG_NS, 'svg');
    svg.setAttribute('viewBox', '0 0 100 100');
    svg.setAttribute('aria-hidden', 'true');
    svg.setAttribute('focusable', 'false');

    const track = document.createElementNS(SVG_NS, 'circle');
    track.setAttribute('class', 'ring__track');
    track.setAttribute('cx', '50');
    track.setAttribute('cy', '50');
    track.setAttribute('r', String(RADIUS));

    this.valueCircle = document.createElementNS(SVG_NS, 'circle');
    this.valueCircle.setAttribute('class', 'ring__value');
    this.valueCircle.setAttribute('cx', '50');
    this.valueCircle.setAttribute('cy', '50');
    this.valueCircle.setAttribute('r', String(RADIUS));
    this.valueCircle.setAttribute('stroke-dasharray', String(CIRCUMFERENCE));
    this.valueCircle.setAttribute('stroke-dashoffset', String(CIRCUMFERENCE));

    svg.append(track, this.valueCircle);

    this.valueText = el('strong', { text: '0%' });
    this.captionText = el('span', { text: state.caption ?? '' });

    this.root = el(
      'div',
      {
        class: 'ring',
        role: 'img',
        style: { '--ring-circumference': String(CIRCUMFERENCE) },
      },
      [svg, el('div', { class: 'ring__caption' }, [this.valueText, this.captionText])]
    );

    this.update(state);
  }

  /**
   * @param {{ ratio?: number, caption?: string, label?: string }} state
   */
  update(state = {}) {
    if (typeof state.ratio === 'number') {
      this.ratio = Math.max(0, Math.min(state.ratio, 1));
    }
    if (state.caption !== undefined) this.captionText.textContent = state.caption;

    const offset = CIRCUMFERENCE * (1 - this.ratio);
    this.valueCircle.setAttribute('stroke-dashoffset', String(offset));

    const display = percent(this.ratio, getLang());
    this.valueText.textContent = display;
    this.root.setAttribute('aria-label', state.label ?? display);

    // Fully covered turns the ring the same mint used everywhere else for
    // "done", so the colour language is consistent across the app.
    this.valueCircle.style.stroke =
      this.ratio >= 1 ? 'var(--success)' : this.ratio > 0 ? 'var(--primary)' : 'var(--text-muted)';
  }

  /**
   * Animate from empty on first paint. Skipped entirely when the user has
   * asked for reduced motion — the final value is simply set.
   */
  reveal() {
    if (prefersReducedMotion()) return;
    this.root.classList.remove('ring--reveal');
    // Force a reflow so re-adding the class restarts the animation.
    void this.root.offsetWidth;
    this.root.classList.add('ring--reveal');
  }

  /** @returns {HTMLElement} */
  get element() {
    return this.root;
  }
}
