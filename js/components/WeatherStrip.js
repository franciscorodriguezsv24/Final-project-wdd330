/**
 * @file WeatherStrip — the forecast block on the event detail page.
 *
 * The view hands it a Forecast object and never learns an API exists.
 */

import { el, icon } from '../utils/dom.js';
import { t, getLang } from '../utils/i18n.js';
import { temperature, windSpeed, percent } from '../utils/format.js';
import { formatTime } from '../utils/dateUtils.js';
import { WeatherService } from '../services/WeatherService.js';

/**
 * @param {import('../services/WeatherService.js').Forecast} forecast
 * @param {{ units?: 'metric'|'imperial', stale?: boolean }} [options]
 * @returns {HTMLElement}
 */
export function weatherStrip(forecast, options = {}) {
  const units = options.units ?? 'metric';
  const lang = getLang();

  const facts = el('div', { class: 'weather__facts' }, [
    fact(t('weather.feelsLike'), temperature(forecast.feelsLikeC, units)),
    fact(t('weather.wind'), windSpeed(forecast.windSpeed, units)),
    fact(t('weather.rainChance'), percent(forecast.pop, lang)),
    fact(t('weather.humidity'), `${forecast.humidity}%`),
  ]);

  const heading = el('div', { class: 'stack', style: { flex: '1', minWidth: '0' } }, [
    el('p', { style: { fontWeight: '600', margin: '0' }, text: capitalize(forecast.description) }),
    facts,
  ]);

  const strip = el(
    'div',
    { class: 'weather' },
    [
      icon(WeatherService.iconFor(forecast.conditionId, forecast.isDaytime), {
        className: 'icon',
        title: forecast.condition,
      }),
      el('span', { class: 'weather__temp', text: temperature(forecast.tempC, units) }),
      heading,
    ].filter(Boolean)
  );

  const wrapper = el('div', { class: 'stack' }, [strip]);

  // The badge is the whole point of the integration: an outdoor activity that
  // is about to be rained on is the failure this app exists to prevent.
  if (forecast.rainRisk) {
    wrapper.prepend(
      el('p', { class: 'badge badge--warning badge--rain', role: 'status' }, [
        icon('umbrella'),
        t('weather.rainLikely'),
      ])
    );
  }

  // The slot is a three-hour bucket, so being explicit about which one this is
  // stops it reading as a forecast for the exact start minute.
  wrapper.append(
    el('p', {
      class: 'field__help',
      text: options.stale
        ? t('weather.cached')
        : t('weather.forTime', { time: formatTime(forecast.timeISO, lang) }),
    })
  );

  return wrapper;
}

/**
 * The compact badge shown on a dashboard card, so the coordinator sees the
 * risk without opening the event.
 * @param {import('../services/WeatherService.js').Forecast} forecast
 * @returns {HTMLElement|null}
 */
export function rainBadge(forecast) {
  if (!forecast?.rainRisk) return null;
  return el('span', { class: 'badge badge--warning badge--rain badge--solid' }, [
    icon('umbrella'),
    percent(forecast.pop, getLang()),
  ]);
}

/**
 * @param {string} label
 * @param {string} value
 * @returns {HTMLElement}
 */
function fact(label, value) {
  return el('span', {}, [`${label} `, el('b', { text: value })]);
}

/** @param {string} value @returns {string} */
function capitalize(value) {
  const text = String(value ?? '');
  return text.charAt(0).toUpperCase() + text.slice(1);
}
