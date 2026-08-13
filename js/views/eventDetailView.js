/**
 * @file eventDetailView — one event: hero, weather, map, RSVP, board, share.
 *
 * Loads the event from local storage by `?id=`, or decodes it from `?e=` when
 * an attendee opens a shared link on a device that has never seen it.
 */

import { qs, el, render, delegate, icon } from '../utils/dom.js';
import { t, getLang } from '../utils/i18n.js';
import { announce } from '../utils/a11y.js';
import { formatDateTime, formatRelative, isWithinForecastWindow } from '../utils/dateUtils.js';
import { FORECAST_HORIZON_DAYS } from '../config/constants.js';
import { eventRepository } from '../repositories/EventRepository.js';
import { attendeeRepositoryFor } from '../repositories/AttendeeRepository.js';
import { assignmentRepositoryFor } from '../repositories/AssignmentRepository.js';
import { WeatherService } from '../services/WeatherService.js';
import { PlacesService } from '../services/PlacesService.js';
import { ShareService } from '../services/ShareService.js';
import { IcsService } from '../services/IcsService.js';
import { weatherStrip } from '../components/WeatherStrip.js';
import { CapacityBar } from '../components/CapacityBar.js';
import { AssignmentBoard } from '../components/AssignmentBoard.js';
import { AttendeeList } from '../components/AttendeeList.js';
import { skeletonWeather, skeletonMap } from '../components/Skeleton.js';
import { errorState, inlineError } from '../components/EmptyState.js';
import { promptModal, confirmModal } from '../components/Modal.js';
import { toast } from '../components/Toast.js';
import { bus, TOPICS } from '../core/EventBus.js';
import { getSettings } from '../core/settings.js';

/** @type {import('../models/EventModel.js').EventModel|null} */
let event = null;
let attendees;
let assignments;
let capacityBar;
let board;
let attendeeList;
/** Whether this device owns the event, or is just viewing a shared link. */
let isOwner = false;
/** @type {(() => void)[]} */
const cleanups = [];

export async function init() {
  const params = new URLSearchParams(window.location.search);
  const id = params.get('id');

  if (id) {
    event = eventRepository.find(id);
    isOwner = Boolean(event);
  }

  // A shared link carries the whole event, so an attendee who has never opened
  // the app still sees everything.
  if (!event) {
    const shared = ShareService.fromCurrentUrl();
    if (shared) {
      event = shared;
      isOwner = Boolean(eventRepository.find(shared.id));
      // Adopt it locally so RSVPs and claims have somewhere to live.
      if (!isOwner) eventRepository.save(shared);
    }
  }

  if (!event) {
    // The static hero still says "Loading event…" at this point, so correct it
    // rather than leaving a heading that contradicts the error below it.
    qs('#event-title').textContent = t('event.notFoundTitle');
    document.title = `${t('event.notFoundTitle')} — Gather`;
    render(
      qs('#event-state'),
      errorState({
        message: t('event.notFound'),
        onRetry: () => window.location.assign('index.html'),
      })
    );
    return;
  }

  attendees = attendeeRepositoryFor(event.id);
  assignments = assignmentRepositoryFor(event.id);

  // A shared event carries its needs list; seed the board once on arrival.
  if (event.needs.length > 0 && assignments.count() === 0) {
    assignments.seedFromNeeds(event.needs);
  }

  renderHero();
  renderSpec();
  renderCapacity();
  renderStructuredData();

  qs('#event-body').hidden = false;
  qs('#rsvp-bar').hidden = false;
  qs('#manage-panel').hidden = !isOwner;

  board = new AssignmentBoard({ mount: qs('#board-mount'), repository: assignments });
  attendeeList = new AttendeeList({
    mount: qs('#attendee-mount'),
    repository: attendees,
    event,
    onChange: () => {
      renderCapacity();
      attendeeList.render();
    },
  });

  bindRsvp();
  bindShare();
  bindManage();
  updateManageLinks();

  loadMap();
  loadWeather();

  cleanups.push(bus.on(TOPICS.assignmentsChanged, () => board.render()));
  cleanups.push(
    bus.on(TOPICS.attendeesChanged, () => {
      renderCapacity();
      attendeeList.render();
    })
  );
}

export function destroy() {
  board?.destroy();
  attendeeList?.destroy();
  cleanups.forEach((off) => off());
  cleanups.length = 0;
}

/* -------------------------------------------------------------------------- */
/* Rendering                                                                  */
/* -------------------------------------------------------------------------- */

/**
 * Fill the authored hero in place.
 *
 * The <h1> and its container are static markup, so the page keeps a valid
 * heading hierarchy before this ever runs. Only the text and the optional cover
 * are set here.
 */
function renderHero() {
  const lang = getLang();
  document.title = `${event.title} — Gather`;

  qs('#event-title').textContent = event.title;

  const cover = qs('#event-cover');
  if (event.coverUrl) {
    cover.src = event.coverUrl;
    cover.loading = 'lazy';
    cover.decoding = 'async';
    cover.hidden = false;
    qs('#event-hero-card').classList.add('hero--has-cover');
    // A dead cover URL should collapse the image, not leave a broken icon.
    cover.addEventListener(
      'error',
      () => {
        cover.hidden = true;
        qs('#event-hero-card').classList.remove('hero--has-cover');
      },
      { once: true }
    );
  } else {
    cover.hidden = true;
    qs('#event-hero-card').classList.remove('hero--has-cover');
  }

  render(
    qs('#event-meta'),
    [
      el('span', {}, [icon('clock'), formatDateTime(event.startISO, lang)]),
      event.location.name ? el('span', {}, [icon('pin'), event.location.name]) : null,
    ].filter(Boolean)
  );

  render(
    qs('#event-badges'),
    [
      el('span', { class: 'badge badge--date', text: formatRelative(event.startISO, lang) }),
      el('span', { class: 'badge', text: t(`type.${event.type}`) }),
      event.isOutdoor
        ? el('span', { class: 'badge badge--accent', text: t('event.outdoor') })
        : null,
      event.isCancelled
        ? el('span', { class: 'badge badge--danger', text: t('status.cancelled') })
        : null,
    ].filter(Boolean)
  );
}

function renderSpec() {
  render(
    qs('#event-description'),
    event.description
      ? el('p', { text: event.description })
      : el('p', { class: 'muted', text: t('event.noDescription') })
  );

  const lang = getLang();
  const rows = [
    [t('event.starts'), formatDateTime(event.startISO, lang)],
    event.endISO ? [t('event.ends'), formatDateTime(event.endISO, lang)] : null,
    event.location.address ? [t('event.address'), event.location.address] : null,
    [t('event.type'), t(`type.${event.type}`)],
    [t('event.setting'), event.isOutdoor ? t('event.outdoor') : t('event.indoor')],
    [
      t('event.capacity'),
      event.hasCapacityLimit ? String(event.capacity) : t('capacity.unlimited'),
    ],
  ].filter(Boolean);

  render(
    qs('#event-spec'),
    rows.map(([term, value]) =>
      el('div', {}, [el('dt', { text: term }), el('dd', { text: value })])
    )
  );
}

function renderCapacity() {
  const tally = attendees.tally();

  if (!capacityBar) {
    capacityBar = new CapacityBar({
      capacity: event.capacity,
      going: tally.headcount,
      waitlist: tally.waitlist,
    });
    render(qs('#capacity-mount'), capacityBar.element);
  } else {
    capacityBar.update({
      capacity: event.capacity,
      going: tally.headcount,
      waitlist: tally.waitlist,
    });
  }
}

/**
 * Fill the Event structured data block so the page is rich-result eligible and
 * so a chat client's link preview has something real to read.
 */
function renderStructuredData() {
  const node = qs('#event-jsonld');
  if (!node) return;

  const payload = {
    '@context': 'https://schema.org',
    '@type': 'Event',
    name: event.title,
    startDate: event.startISO,
    eventStatus: event.isCancelled
      ? 'https://schema.org/EventCancelled'
      : 'https://schema.org/EventScheduled',
    eventAttendanceMode: 'https://schema.org/OfflineEventAttendanceMode',
    url: ShareService.urlFor(event),
  };

  if (event.endISO) payload.endDate = event.endISO;
  if (event.description) payload.description = event.description;
  if (event.coverUrl) payload.image = event.coverUrl;

  if (event.location.name) {
    payload.location = {
      '@type': 'Place',
      name: event.location.name,
      address: event.location.address || event.location.name,
    };
    if (event.hasCoordinates) {
      payload.location.geo = {
        '@type': 'GeoCoordinates',
        latitude: event.location.lat,
        longitude: event.location.lng,
      };
    }
  }

  node.textContent = JSON.stringify(payload, null, 2);
}

/* -------------------------------------------------------------------------- */
/* Network-backed blocks                                                      */
/* -------------------------------------------------------------------------- */

async function loadMap() {
  const mount = qs('#map-mount');

  if (!event.hasCoordinates) {
    render(
      mount,
      el('div', { class: 'notice' }, [
        icon('pin'),
        el('div', {}, [
          el('p', { text: t('event.noCoordinates') }),
          el(
            'a',
            {
              class: 'btn btn--ghost btn--sm',
              href: PlacesService.directionsUrl(event.location),
              target: '_blank',
              rel: 'noopener noreferrer',
            },
            [t('action.openInMaps'), icon('external')]
          ),
        ]),
      ])
    );
    return;
  }

  render(mount, skeletonMap());

  const coords = { lat: event.location.lat, lng: event.location.lng };
  const url = await PlacesService.staticMapUrl(coords);

  if (!url) {
    render(mount, inlineError(t('event.mapUnavailable')));
    return;
  }

  // The map is an <img>, so there is no response to inspect: the only signal
  // that the proxy is absent is the image failing to load. On the first
  // failure, retry once against the direct provider URL — that is what makes
  // the map work under a plain `npm run dev` as well as on Netlify. A second
  // failure is a real failure.
  let attempt = 0;
  const handleImageError = async (imageEvent) => {
    const image = imageEvent.target;
    attempt += 1;

    // Attempt 1: the proxy is missing (a plain static server), so try the
    // provider directly with a local key.
    if (attempt === 1) {
      const direct = await PlacesService.staticMapUrl(coords, { forceDirect: true });
      if (direct && direct !== url) {
        image.src = direct;
        return;
      }
    }

    // Attempt 2: in production there is no local key, so the only realistic
    // cause is a cold start timing out the serverless function. One retry
    // against the same URL is usually warm. The cache-buster is required
    // because the browser has already cached the failed response.
    if (attempt <= 2) {
      image.src = `${url}${url.includes('?') ? '&' : '?'}retry=${attempt}`;
      return;
    }

    image
      .closest('.map-figure')
      ?.replaceWith(inlineError(t('event.mapUnavailable'), () => loadMap()));
  };

  render(
    mount,
    el('figure', { class: 'map-figure' }, [
      el('img', {
        src: url,
        alt: t('event.mapAlt', { venue: event.location.name }),
        loading: 'lazy',
        decoding: 'async',
        width: '640',
        height: '400',
        onError: handleImageError,
      }),
      el('figcaption', {}, [
        el('p', { text: event.location.address || event.location.name }),
        el(
          'a',
          {
            class: 'btn btn--secondary btn--sm',
            href: PlacesService.directionsUrl(event.location),
            target: '_blank',
            rel: 'noopener noreferrer',
            style: { marginBlockStart: 'var(--space-2)' },
          },
          [icon('map'), t('action.openInMaps'), icon('external')]
        ),
      ]),
    ])
  );
}

async function loadWeather() {
  const mount = qs('#weather-mount');

  // An outdoor event beyond the five-day horizon has no forecast to show, but
  // rendering nothing at all reads as "the weather feature is broken" — which
  // is exactly how it looked for an event four months out. Say why instead.
  if (!event.wantsForecast) {
    const outOfRange =
      event.isOutdoor &&
      event.hasCoordinates &&
      !event.isCancelled &&
      !isWithinForecastWindow(event.startISO, FORECAST_HORIZON_DAYS);

    render(
      mount,
      outOfRange
        ? el('p', { class: 'notice' }, [
            icon('clock'),
            el('span', { text: t('weather.tooFarOut', { days: FORECAST_HORIZON_DAYS }) }),
          ])
        : []
    );
    return;
  }

  render(mount, skeletonWeather());

  try {
    const { forecast, stale } = await WeatherService.forEvent(event, {
      units: getSettings().units,
    });

    if (!forecast) {
      render(mount, []);
      return;
    }

    render(mount, weatherStrip(forecast, { units: getSettings().units, stale }));
    if (forecast.rainRisk) announce(t('weather.rainLikely'), 'polite');
  } catch (error) {
    console.warn('Weather unavailable.', error);
    render(
      mount,
      inlineError(t('weather.unavailable'), () => loadWeather())
    );
  }
}

/* -------------------------------------------------------------------------- */
/* Actions                                                                    */
/* -------------------------------------------------------------------------- */

function bindRsvp() {
  cleanups.push(
    delegate(qs('#rsvp-bar'), 'click', '[data-rsvp]', async (_e, target) => {
      const status = target.dataset.rsvp;

      const name = await promptModal({
        title: t('rsvp.title'),
        label: t('rsvp.yourName'),
        help: t('rsvp.nameHelp'),
      });
      if (!name) return;

      // Near-duplicates are confirmed, not silently merged or silently added:
      // two different people really can share a name.
      const duplicate = attendees.findDuplicateName(name);
      if (duplicate) {
        const proceed = await confirmModal({
          title: t('rsvp.duplicateTitle'),
          message: t('rsvp.duplicateMessage', { name: duplicate }),
          confirmLabel: t('rsvp.addAnyway'),
        });
        if (!proceed) return;
      }

      let guests = 0;
      if (status === 'going') {
        const answer = await promptModal({
          title: t('rsvp.guestsTitle'),
          label: t('rsvp.guestsLabel'),
          type: 'number',
          value: '0',
          min: 0,
          max: 20,
        });
        guests = Math.max(0, Number(answer) || 0);
      }

      const saved = attendees.rsvp({ name, status, guests }, event);

      if (saved.isWaitlisted && status === 'going') {
        toast(t('rsvp.waitlisted', { name }), { variant: 'default' });
        announce(t('rsvp.waitlistedAnnounce', { name }), 'assertive');
      } else {
        toast(t('rsvp.recorded', { name }), { variant: 'success' });
      }

      renderCapacity();
      attendeeList.render();
    })
  );
}

function bindShare() {
  const shareUrl = () => ShareService.urlFor(event);

  const copyLink = qs('#copy-link');
  const onCopyLink = async () => {
    const ok = await ShareService.copy(shareUrl());
    toast(ok ? t('share.linkCopied') : t('share.copyFailed'), {
      variant: ok ? 'success' : 'error',
    });
  };
  copyLink.addEventListener('click', onCopyLink);
  cleanups.push(() => copyLink.removeEventListener('click', onCopyLink));

  const copySummary = qs('#copy-summary');
  const onCopySummary = async () => {
    const text = ShareService.toPlainText(event, {
      assignments: assignments.all(),
      goingCount: attendees.tally().headcount,
      lang: getLang(),
    });
    const ok = await ShareService.copy(text);
    toast(ok ? t('share.summaryCopied') : t('share.copyFailed'), {
      variant: ok ? 'success' : 'error',
    });
  };
  copySummary.addEventListener('click', onCopySummary);
  cleanups.push(() => copySummary.removeEventListener('click', onCopySummary));

  const nativeShare = qs('#native-share');
  if (ShareService.canUseNativeShare) {
    nativeShare.hidden = false;
    const onNativeShare = async () => {
      await ShareService.nativeShare({
        title: event.title,
        text: t('share.inviteText', { title: event.title }),
        url: shareUrl(),
      });
    };
    nativeShare.addEventListener('click', onNativeShare);
    cleanups.push(() => nativeShare.removeEventListener('click', onNativeShare));
  }

  const downloadIcs = qs('#download-ics');
  const onDownloadIcs = () => {
    IcsService.download(event, { shareUrl: shareUrl() });
    toast(t('share.icsDownloaded'), { variant: 'success' });
  };
  downloadIcs.addEventListener('click', onDownloadIcs);
  cleanups.push(() => downloadIcs.removeEventListener('click', onDownloadIcs));
}

function bindManage() {
  const cancelButton = qs('#cancel-event');
  const onCancel = async () => {
    const confirmed = await confirmModal({
      title: t('event.cancelTitle'),
      message: t('event.cancelMessage'),
      confirmLabel: t('action.cancelEvent'),
      destructive: true,
    });
    if (!confirmed) return;

    event = eventRepository.save(
      event.with({ status: event.isCancelled ? 'upcoming' : 'cancelled' })
    );
    toast(t(event.isCancelled ? 'event.cancelled' : 'event.restored'), { variant: 'success' });
    renderHero();
    renderStructuredData();
  };
  cancelButton.addEventListener('click', onCancel);
  cleanups.push(() => cancelButton.removeEventListener('click', onCancel));

  const deleteButton = qs('#delete-event');
  const onDelete = async () => {
    const confirmed = await confirmModal({
      title: t('event.deleteTitle'),
      message: t('event.deleteMessage', { title: event.title }),
      confirmLabel: t('action.delete'),
      destructive: true,
    });
    if (!confirmed) return;

    // Removes the roster, the board and the budget too, so no orphaned keys
    // are left consuming the storage budget.
    eventRepository.removeWithChildren(event.id);
    window.location.href = 'index.html';
  };
  deleteButton.addEventListener('click', onDelete);
  cleanups.push(() => deleteButton.removeEventListener('click', onDelete));
}

function updateManageLinks() {
  const id = encodeURIComponent(event.id);
  qs('#checkin-link').href = `checkin.html?id=${id}`;
  qs('#report-link').href = `report.html?id=${id}`;
}
