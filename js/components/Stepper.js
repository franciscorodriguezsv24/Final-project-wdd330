/**
 * @file Stepper — the three-step progress indicator in the event builder.
 *
 * Steps are buttons, not decoration: any step already visited can be jumped
 * back to. Forward movement still goes through validation.
 */

import { qsa } from '../utils/dom.js';
import { announce } from '../utils/a11y.js';
import { t } from '../utils/i18n.js';

export class Stepper {
  /**
   * @param {object} config
   * @param {HTMLElement} config.nav the <ol class="stepper">
   * @param {HTMLElement[]} config.panels one per step, in order
   * @param {(from: number, to: number) => boolean} [config.canLeave]
   *   return false to block a forward move that failed validation
   */
  constructor(config) {
    this.nav = config.nav;
    this.panels = config.panels;
    this.canLeave = config.canLeave ?? (() => true);
    this.current = 0;
    /** Steps the user has completed at least once, so they can return freely. */
    this.visited = new Set([0]);

    this.buttons = qsa('.stepper__btn', this.nav);
    this.buttons.forEach((button, index) => {
      button.addEventListener('click', () => this.goTo(index));
    });

    this.show(0);
  }

  /** @returns {number} */
  get index() {
    return this.current;
  }

  /** @returns {number} */
  get count() {
    return this.panels.length;
  }

  /** @returns {boolean} */
  get isLast() {
    return this.current === this.count - 1;
  }

  /**
   * Move to a step, validating on the way forward.
   * @param {number} target
   * @returns {boolean} whether the move happened
   */
  goTo(target) {
    if (target === this.current) return true;
    if (target < 0 || target >= this.count) return false;

    // Going back is always allowed — the draft is autosaved, so nothing is
    // lost, and blocking it just traps someone who mistyped on step one.
    if (target > this.current && !this.canLeave(this.current, target)) return false;

    this.show(target);
    return true;
  }

  /** @returns {boolean} */
  next() {
    return this.goTo(this.current + 1);
  }

  /** @returns {boolean} */
  previous() {
    return this.goTo(this.current - 1);
  }

  /** @param {number} index */
  show(index) {
    this.current = index;
    this.visited.add(index);

    this.panels.forEach((panel, i) => {
      panel.hidden = i !== index;
    });

    this.buttons.forEach((button, i) => {
      if (i === index) button.setAttribute('aria-current', 'step');
      else button.removeAttribute('aria-current');
      button.dataset.complete = String(this.visited.has(i) && i < index);
    });

    const heading = this.panels[index].querySelector('legend, h2');
    announce(
      t('builder.stepAnnounce', {
        current: index + 1,
        total: this.count,
        title: heading?.textContent?.trim() ?? '',
      })
    );

    // Focus the panel itself, not its first input: a screen reader then reads
    // the step heading before the field, which is the context that matters.
    const panel = this.panels[index];
    if (!panel.hasAttribute('tabindex')) panel.setAttribute('tabindex', '-1');
    panel.focus({ preventScroll: true });
    panel.scrollIntoView({ block: 'nearest' });
  }

  /** Mark a step complete in the indicator. @param {number} index */
  markComplete(index) {
    this.visited.add(index);
    const button = this.buttons[index];
    if (button) button.dataset.complete = 'true';
  }
}
