/**
 * @file checkinView — door mode.
 *
 * Designed for the actual moment it is used: standing outdoors, one hand, a
 * queue of people, and probably no signal. That drives every decision here —
 * 56px rows, dark chrome, a cached QR image, and a counter that never moves
 * off screen.
 */

import { qs, el, render, delegate, icon } from '../utils/dom.js';
import { t, getLang } from '../utils/i18n.js';
import { announce, prefersReducedMotion } from '../utils/a11y.js';
import { formatTime } from '../utils/dateUtils.js';
import { eventRepository } from '../repositories/EventRepository.js';
import { attendeeRepositoryFor } from '../repositories/AttendeeRepository.js';
import { QrService } from '../services/QrService.js';
import { ShareService } from '../services/ShareService.js';
import { emptyState, errorState, inlineError } from '../components/EmptyState.js';
import { promptModal } from '../components/Modal.js';
import { bus, TOPICS } from '../core/EventBus.js';

/** @type {import('../models/EventModel.js').EventModel|null} */
let event = null;
let attendees;
/** @type {(() => void)[]} */
const cleanups = [];

export async function init() {
  const id = new URLSearchParams(window.location.search).get('id');
  event = id ? eventRepository.find(id) : null;

  if (!event) {
    render(
      qs('#roster-state'),
      errorState({
        message: t('event.notFound'),
        onRetry: () => window.location.assign('index.html'),
      })
    );
    return;
  }

  attendees = attendeeRepositoryFor(event.id);

  qs('#checkin-event-title').textContent = event.title;
  qs('#back-to-event').href = `event.html?id=${encodeURIComponent(event.id)}`;
  document.title = `${t('checkin.mode')} — ${event.title}`;

  renderQr();
  renderRoster();
  bindRoster();
  bindWalkUp();
  bindPrint();

  cleanups.push(bus.on(TOPICS.attendeesChanged, () => renderRoster()));
}

export function destroy() {
  cleanups.forEach((off) => off());
  cleanups.length = 0;
}

/* -------------------------------------------------------------------------- */
/* QR                                                                         */
/* -------------------------------------------------------------------------- */

function renderQr() {
  const mount = qs('#qr-mount');
  const shareUrl = ShareService.urlFor(event);
  const src = QrService.forEvent(shareUrl, 'screen');

  const image = el('img', {
    src,
    alt: t('checkin.qrAlt', { title: event.title }),
    width: '512',
    height: '512',
    // Not lazy: this is the first thing the screen exists to show, and
    // fetching it eagerly is what puts it in the HTTP cache before the venue.
    loading: 'eager',
    decoding: 'async',
    onError: () => render(mount, inlineError(t('checkin.qrUnavailable'), renderQr)),
  });

  render(
    mount,
    el('figure', { class: 'qr-frame' }, [image, el('figcaption', { text: event.title })])
  );

  // Warm the print-resolution version too, so printing at the door works offline.
  QrService.preload(QrService.forEvent(shareUrl, 'print'));
}

/* -------------------------------------------------------------------------- */
/* Roster                                                                     */
/* -------------------------------------------------------------------------- */

function renderRoster() {
  const list = qs('#roster-mount');
  const stateMount = qs('#roster-state');
  const roster = attendees.checkInRoster();
  const tally = attendees.tally();

  qs('#checkin-count').textContent = String(tally.arrived);
  qs('#checkin-expected').textContent = String(roster.length);

  render(stateMount, []);

  if (roster.length === 0) {
    render(list, []);
    render(
      stateMount,
      emptyState({
        icon: 'users',
        title: t('checkin.noRoster'),
        message: t('checkin.noRosterHelp'),
        action: { label: t('checkin.walkUp'), onClick: addWalkUp },
      })
    );
    return;
  }

  render(
    list,
    roster.map((attendee) => rosterRow(attendee))
  );
}

/**
 * @param {import('../models/Attendee.js').Attendee} attendee
 * @returns {HTMLElement}
 */
function rosterRow(attendee) {
  const guests =
    attendee.guests > 0 ? el('span', { class: 'roster__time', text: `+${attendee.guests}` }) : null;

  return el('li', {}, [
    el(
      'button',
      {
        class: 'roster__row',
        type: 'button',
        dataset: { attendeeId: attendee.id, checked: String(attendee.hasArrived) },
        // aria-pressed communicates arrival state without relying on colour.
        'aria-pressed': String(attendee.hasArrived),
      },
      [
        icon(attendee.hasArrived ? 'check' : 'circle'),
        el('span', { class: 'roster__name', text: attendee.name }),
        guests,
        attendee.hasArrived
          ? el('span', { class: 'roster__time', text: formatTime(attendee.checkedInAt, getLang()) })
          : null,
      ].filter(Boolean)
    ),
  ]);
}

function bindRoster() {
  cleanups.push(
    delegate(qs('#roster-mount'), 'click', '.roster__row', (_e, target) => {
      const attendeeId = target.dataset.attendeeId;
      const attendee = attendees.find(attendeeId);
      if (!attendee) return;

      if (attendee.hasArrived) {
        // A mis-tap at a door has to be reversible.
        attendees.undoCheckIn(attendeeId);
        announce(t('checkin.undone', { name: attendee.name }));
        return;
      }

      attendees.checkIn(attendeeId);
      announce(t('checkin.arrivedAnnounce', { name: attendee.name }), 'polite');

      // The success pulse plays on the row that was tapped, before the
      // re-render replaces it. Skipped under reduced motion.
      if (!prefersReducedMotion()) {
        target.dataset.justChecked = 'true';
      }
    })
  );
}

function bindWalkUp() {
  const button = qs('#add-walkup');
  button.addEventListener('click', addWalkUp);
  cleanups.push(() => button.removeEventListener('click', addWalkUp));
}

/** Someone who never RSVP'd but turned up anyway. */
async function addWalkUp() {
  const name = await promptModal({
    title: t('checkin.walkUpTitle'),
    label: t('checkin.walkUpLabel'),
    help: t('checkin.walkUpHelp'),
  });
  if (!name) return;

  attendees.addWalkUp(name);
  announce(t('checkin.arrivedAnnounce', { name }), 'polite');
}

function bindPrint() {
  const button = qs('#print-qr');
  const onPrint = () => window.print();
  button.addEventListener('click', onPrint);
  cleanups.push(() => button.removeEventListener('click', onPrint));
}
