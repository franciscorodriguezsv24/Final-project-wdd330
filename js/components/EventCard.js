/**
 * @file EventCard — one event in the dashboard grid.
 *
 * The whole card is clickable via a stretched pseudo-element on the title
 * link, so there is exactly one link in the tab order per card rather than
 * three overlapping ones.
 */

import { el, icon } from '../utils/dom.js';
import { t, getLang } from '../utils/i18n.js';
import { formatDateChip, formatTime, formatRelative } from '../utils/dateUtils.js';
import { truncate } from '../utils/format.js';
import { rainBadge } from './WeatherStrip.js';
import { CapacityBar } from './CapacityBar.js';

/**
 * @param {import('../models/EventModel.js').EventModel} event
 * @param {object} [context]
 * @param {number} [context.index] used for the CSS stagger delay
 * @param {number} [context.going]
 * @param {number} [context.waitlist]
 * @param {import('../services/WeatherService.js').Forecast} [context.forecast]
 * @returns {HTMLElement}
 */
export function eventCard(event, context = {}) {
  const lang = getLang();
  const { index = 0, going = 0, waitlist = 0, forecast } = context;

  const badges = el(
    'div',
    { class: 'card__media-badges' },
    [
      el('span', {
        class: 'badge badge--date badge--solid',
        text: formatDateChip(event.startISO, lang),
      }),
      rainBadge(forecast),
      event.isCancelled
        ? el('span', { class: 'badge badge--danger badge--solid', text: t('status.cancelled') })
        : null,
    ].filter(Boolean)
  );

  const media = el('div', { class: 'card__media' }, [
    event.coverUrl
      ? el('img', {
          src: event.coverUrl,
          alt: '',
          loading: 'lazy',
          decoding: 'async',
          width: '640',
          height: '360',
        })
      : null,
    badges,
  ]);

  const meta = el(
    'div',
    { class: 'card__meta' },
    [
      el('span', {}, [icon('clock'), formatTime(event.startISO, lang)]),
      event.location.name ? el('span', {}, [icon('pin'), truncate(event.location.name, 28)]) : null,
      el('span', {}, [icon('tag'), t(`type.${event.type}`)]),
    ].filter(Boolean)
  );

  const capacity = new CapacityBar({ capacity: event.capacity, going, waitlist });

  const body = el('div', { class: 'card__body' }, [
    el('p', { class: 'eyebrow', text: formatRelative(event.startISO, lang) }),
    el('h3', { class: 'card__title' }, [
      el('a', { href: `event.html?id=${encodeURIComponent(event.id)}`, text: event.title }),
    ]),
    meta,
    el('div', { class: 'card__footer' }, [capacity.element]),
  ]);

  return el(
    'li',
    {
      class: 'card animate-in',
      style: { '--i': String(index) },
      dataset: { eventId: event.id, type: event.type, status: event.effectiveStatus },
    },
    [media, body]
  );
}
