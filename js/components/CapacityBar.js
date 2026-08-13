/**
 * @file CapacityBar — the RSVP fill indicator.
 *
 * Exposed as a real progressbar to assistive technology, with the human
 * sentence ("18 of 40 going") as its aria-valuetext, because "45%" alone tells
 * a screen-reader user nothing useful about whether to invite one more person.
 */

import { el } from '../utils/dom.js';
import { t, getLang } from '../utils/i18n.js';
import { percent } from '../utils/format.js';

export class CapacityBar {
  /**
   * @param {{ capacity: number, going: number, waitlist?: number }} state
   */
  constructor(state) {
    this.state = { waitlist: 0, ...state };
    this.root = el('div', { class: 'capacity' });
    this.fill = el('div', { class: 'capacity__fill' });
    this.count = el('strong', { class: 'capacity__count' });
    this.caption = el('span', {});

    this.track = el(
      'div',
      {
        class: 'capacity__track',
        role: 'progressbar',
        'aria-valuemin': '0',
        'aria-valuemax': '100',
      },
      [this.fill]
    );

    this.root.append(
      el('div', { class: 'capacity__label' }, [this.count, this.caption]),
      this.track
    );

    this.update(this.state);
  }

  /**
   * @param {{ capacity: number, going: number, waitlist?: number }} state
   */
  update(state) {
    this.state = { ...this.state, ...state };
    const { capacity, going, waitlist } = this.state;

    const unlimited = !capacity || capacity <= 0;
    const ratio = unlimited ? 0 : Math.min(going / capacity, 1);

    // An unlimited event has no meaningful bar, so it renders as a plain count
    // rather than a permanently empty track.
    this.track.hidden = unlimited;

    this.fill.style.width = unlimited ? '0%' : `${ratio * 100}%`;
    this.root.dataset.level = unlimited
      ? 'ok'
      : ratio >= 1
        ? 'full'
        : ratio >= 0.75
          ? 'warn'
          : 'ok';

    this.count.textContent = unlimited ? String(going) : `${going} / ${capacity}`;

    const parts = [];
    if (unlimited) {
      parts.push(t('capacity.unlimited'));
    } else if (ratio >= 1) {
      parts.push(t('capacity.full'));
    } else {
      parts.push(t('capacity.seatsLeft', { count: capacity - going }));
    }
    if (waitlist > 0) parts.push(t('capacity.waitlist', { count: waitlist }));
    this.caption.textContent = parts.join(' · ');

    this.track.setAttribute('aria-valuenow', String(Math.round(ratio * 100)));
    this.track.setAttribute(
      'aria-valuetext',
      unlimited
        ? t('capacity.goingCount', { count: going })
        : `${t('capacity.goingOf', { going, capacity })} (${percent(ratio, getLang())})`
    );
  }

  /** @returns {HTMLElement} */
  get element() {
    return this.root;
  }
}
