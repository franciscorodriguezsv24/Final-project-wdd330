/**
 * @file AttendeeList — the RSVP roster on the event detail page.
 *
 * Separate from the check-in roster: this one is for editing before the day,
 * that one is for tapping names at a door.
 */

import { el, icon, delegate, render } from '../utils/dom.js';
import { t, getLang } from '../utils/i18n.js';
import { announce } from '../utils/a11y.js';
import { plural } from '../utils/format.js';
import { confirmModal } from './Modal.js';

export class AttendeeList {
  /**
   * @param {object} config
   * @param {HTMLElement} config.mount
   * @param {import('../repositories/AttendeeRepository.js').default} config.repository
   * @param {import('../models/EventModel.js').EventModel} config.event
   * @param {() => void} [config.onChange]
   */
  constructor(config) {
    this.mount = config.mount;
    this.repository = config.repository;
    this.event = config.event;
    this.onChange = config.onChange ?? (() => {});

    this.list = el('ul', { class: 'roster' });
    render(this.mount, this.list);

    this.releaseRemove = delegate(this.mount, 'click', '[data-action="remove"]', (_e, target) =>
      this.#handleRemove(target.dataset.attendeeId)
    );

    this.render();
  }

  render() {
    const attendees = this.repository.all();

    if (attendees.length === 0) {
      render(this.list, el('li', { class: 'muted', text: t('rsvp.noneYet') }));
      return;
    }

    // Going first, then maybe, then waitlist, then declined — the order the
    // coordinator actually cares about.
    const order = { going: 0, maybe: 1, waitlist: 2, declined: 3 };
    const sorted = [...attendees].sort(
      (a, b) => order[a.status] - order[b.status] || a.name.localeCompare(b.name)
    );

    render(
      this.list,
      sorted.map((attendee) => this.#row(attendee))
    );
  }

  /**
   * @param {import('../models/Attendee.js').Attendee} attendee
   * @returns {HTMLElement}
   */
  #row(attendee) {
    const badgeVariant = {
      going: 'success',
      maybe: 'neutral',
      waitlist: 'warning',
      declined: 'danger',
    }[attendee.status];

    const guests =
      attendee.guests > 0
        ? el('span', {
            class: 'roster__time',
            text: `+${attendee.guests} ${plural(attendee.guests, getLang(), {
              one: t('rsvp.guest'),
              other: t('rsvp.guests'),
            })}`,
          })
        : null;

    return el('li', { class: 'roster__row', dataset: { status: attendee.status } }, [
      el('span', { class: 'roster__name', text: attendee.name }),
      guests,
      el('span', { class: `badge badge--${badgeVariant}`, text: t(`rsvp.${attendee.status}`) }),
      el(
        'button',
        {
          class: 'btn btn--ghost btn--sm',
          type: 'button',
          dataset: { action: 'remove', attendeeId: attendee.id },
          'aria-label': t('rsvp.removeLabel', { name: attendee.name }),
        },
        [icon('trash')]
      ),
    ]);
  }

  /** @param {string} attendeeId */
  async #handleRemove(attendeeId) {
    const attendee = this.repository.find(attendeeId);
    if (!attendee) return;

    const confirmed = await confirmModal({
      title: t('rsvp.removeTitle'),
      message: t('rsvp.removeMessage', { name: attendee.name }),
      confirmLabel: t('action.remove'),
      destructive: true,
    });
    if (!confirmed) return;

    this.repository.remove(attendeeId);

    // A withdrawal is exactly when the waitlist should move, so promotion runs
    // here rather than waiting for someone to reload the page.
    const promoted = this.repository.promoteFromWaitlist(this.event);
    if (promoted.length > 0) {
      announce(
        t('rsvp.promoted', { names: promoted.map((person) => person.name).join(', ') }),
        'assertive'
      );
    }

    this.onChange();
  }

  destroy() {
    this.releaseRemove?.();
  }
}
