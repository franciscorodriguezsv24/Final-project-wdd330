/**
 * @file reportView — the one-page post-event report.
 *
 * Every number here is derived from data the app already has: attendance rate,
 * RSVP accuracy (predicted versus actual), assignment completion and budget
 * variance. Bars animate up from zero when the section scrolls into view,
 * triggered by IntersectionObserver rather than a scroll listener.
 */

import { qs, el, render } from '../utils/dom.js';
import { t, getLang } from '../utils/i18n.js';
import { percent, currency } from '../utils/format.js';
import { formatDateTime, formatTime } from '../utils/dateUtils.js';
import { prefersReducedMotion } from '../utils/a11y.js';
import { eventRepository } from '../repositories/EventRepository.js';
import { attendeeRepositoryFor } from '../repositories/AttendeeRepository.js';
import { assignmentRepositoryFor } from '../repositories/AssignmentRepository.js';
import { budgetRepositoryFor } from '../repositories/BudgetRepository.js';
import { errorState } from '../components/EmptyState.js';

/** @type {IntersectionObserver|null} */
let observer = null;
/** @type {(() => void)[]} */
const cleanups = [];

export async function init() {
  const id = new URLSearchParams(window.location.search).get('id');
  const event = id ? eventRepository.find(id) : null;

  if (!event) {
    render(
      qs('#report-state'),
      errorState({
        message: t('event.notFound'),
        onRetry: () => window.location.assign('index.html'),
      })
    );
    return;
  }

  const attendees = attendeeRepositoryFor(event.id);
  const assignments = assignmentRepositoryFor(event.id);
  const budget = budgetRepositoryFor(event.id);

  const metrics = computeMetrics(event, attendees, assignments, budget);

  qs('#report-event-title').textContent = event.title;
  qs('#report-subtitle').textContent = formatDateTime(event.startISO, getLang());
  qs('#report-back').href = `event.html?id=${encodeURIComponent(event.id)}`;
  document.title = `${t('report.heading')} — ${event.title}`;

  renderStats(metrics);
  renderBars(metrics);
  renderSpec(event, metrics);
  renderRoster(attendees);
  bindPrint();
}

export function destroy() {
  observer?.disconnect();
  observer = null;
  cleanups.forEach((off) => off());
  cleanups.length = 0;
}

/* -------------------------------------------------------------------------- */
/* Metrics                                                                    */
/* -------------------------------------------------------------------------- */

/**
 * @param {import('../models/EventModel.js').EventModel} event
 * @param {*} attendees
 * @param {*} assignments
 * @param {*} budget
 */
function computeMetrics(event, attendees, assignments, budget) {
  const tally = attendees.tally();
  const roster = attendees.going();
  const expected = tally.headcount;
  const arrived = tally.arrived;

  const coverage = assignments.coverage();
  const budgetSummary = budget.summary(arrived || expected);

  return {
    expected,
    arrived,
    // Attendance rate: who actually walked through the door, against who said
    // they would. This is the number that makes the next event's guess better.
    attendanceRate: expected === 0 ? 0 : arrived / expected,
    // RSVP accuracy is deliberately the same ratio clamped to 1: over-arrival
    // (people who never RSVP'd) should not read as "110% accurate".
    rsvpAccuracy: expected === 0 ? 0 : Math.min(arrived / expected, 1),
    responded: tally.going + tally.maybe + tally.declined,
    maybeCount: tally.maybe,
    declinedCount: tally.declined,
    waitlistCount: tally.waitlist,
    fillRate: event.hasCapacityLimit ? Math.min(expected / event.capacity, 1) : null,
    coverage,
    budget: budgetSummary,
    firstArrival: firstArrivalTime(roster),
    lastArrival: lastArrivalTime(roster),
  };
}

/** @param {import('../models/Attendee.js').Attendee[]} roster */
function firstArrivalTime(roster) {
  const stamps = roster.filter((a) => a.hasArrived).map((a) => a.checkedInAt);
  return stamps.length ? stamps.sort()[0] : null;
}

/** @param {import('../models/Attendee.js').Attendee[]} roster */
function lastArrivalTime(roster) {
  const stamps = roster.filter((a) => a.hasArrived).map((a) => a.checkedInAt);
  return stamps.length ? stamps.sort()[stamps.length - 1] : null;
}

/* -------------------------------------------------------------------------- */
/* Rendering                                                                  */
/* -------------------------------------------------------------------------- */

function renderStats(metrics) {
  const lang = getLang();

  const stats = [
    { value: String(metrics.arrived), label: t('report.arrived') },
    { value: String(metrics.expected), label: t('report.expected') },
    { value: percent(metrics.attendanceRate, lang), label: t('report.attendanceRate') },
    { value: percent(metrics.coverage.ratio, lang), label: t('report.assignmentsCovered') },
  ];

  render(
    qs('#report-stats'),
    stats.map((stat) =>
      el('div', { class: 'stat' }, [
        el('strong', { class: 'stat__value', text: stat.value }),
        el('span', { class: 'stat__label', text: stat.label }),
      ])
    )
  );
}

function renderBars(metrics) {
  const lang = getLang();

  const series = [
    { label: t('report.attendance'), ratio: metrics.attendanceRate },
    { label: t('report.rsvpAccuracy'), ratio: metrics.rsvpAccuracy },
    { label: t('report.assignments'), ratio: metrics.coverage.ratio },
    { label: t('report.fill'), ratio: metrics.fillRate ?? 0 },
  ];

  const container = qs('#report-bars');
  container.setAttribute(
    'aria-label',
    series.map((item) => `${item.label}: ${percent(item.ratio, lang)}`).join('. ')
  );

  render(
    container,
    series.map((item) =>
      el('div', { class: 'bars__item' }, [
        el('span', { class: 'bars__value', text: percent(item.ratio, lang) }),
        el('div', {
          class: 'bars__bar',
          dataset: { target: String(Math.round(item.ratio * 100)) },
        }),
        el('span', { class: 'bars__label', text: item.label }),
      ])
    )
  );

  revealBars(container);
}

/**
 * Grow the bars from zero the first time the section is seen.
 *
 * IntersectionObserver rather than a scroll handler: it fires once, off the
 * main thread, and does not run on every frame of a scroll.
 */
function revealBars(container) {
  const grow = () => {
    container.querySelectorAll('.bars__bar').forEach((bar) => {
      bar.style.height = `${bar.dataset.target}%`;
    });
  };

  if (prefersReducedMotion() || !('IntersectionObserver' in window)) {
    grow();
    return;
  }

  observer = new IntersectionObserver(
    (entries, obs) => {
      entries.forEach((entry) => {
        if (!entry.isIntersecting) return;
        grow();
        obs.disconnect();
      });
    },
    { threshold: 0.25 }
  );

  observer.observe(container);
}

function renderSpec(event, metrics) {
  const lang = getLang();

  const rows = [
    [t('report.responded'), String(metrics.responded)],
    [t('report.maybe'), String(metrics.maybeCount)],
    [t('report.declined'), String(metrics.declinedCount)],
    [t('report.waitlisted'), String(metrics.waitlistCount)],
    [
      t('report.assignmentLines'),
      `${metrics.coverage.coveredLines} / ${metrics.coverage.totalLines}`,
    ],
    metrics.firstArrival
      ? [t('report.firstArrival'), formatTime(metrics.firstArrival, lang)]
      : null,
    metrics.lastArrival ? [t('report.lastArrival'), formatTime(metrics.lastArrival, lang)] : null,
    metrics.budget.estimated > 0
      ? [t('report.budgetEstimated'), currency(metrics.budget.estimated, lang)]
      : null,
    metrics.budget.reconciled
      ? [t('report.budgetActual'), currency(metrics.budget.actual, lang)]
      : null,
    metrics.budget.perPerson > 0
      ? [t('report.costPerPerson'), currency(metrics.budget.perPerson, lang)]
      : null,
  ].filter(Boolean);

  render(
    qs('#report-spec'),
    rows.map(([term, value]) =>
      el('div', {}, [el('dt', { text: term }), el('dd', { text: value })])
    )
  );
}

function renderRoster(attendees) {
  const roster = attendees.checkInRoster();
  const lang = getLang();

  if (roster.length === 0) {
    render(qs('#report-roster'), el('li', { class: 'muted', text: t('rsvp.noneYet') }));
    return;
  }

  render(
    qs('#report-roster'),
    roster.map((attendee) =>
      el('li', { class: 'roster__row', dataset: { checked: String(attendee.hasArrived) } }, [
        el('span', { class: 'roster__name', text: attendee.name }),
        attendee.guests > 0
          ? el('span', { class: 'roster__time', text: `+${attendee.guests}` })
          : null,
        el('span', {
          class: `badge badge--${attendee.hasArrived ? 'success' : 'neutral'}`,
          text: attendee.hasArrived ? formatTime(attendee.checkedInAt, lang) : t('report.noShow'),
        }),
      ])
    )
  );
}

function bindPrint() {
  const button = qs('#print-report');
  const onPrint = () => window.print();
  button.addEventListener('click', onPrint);
  cleanups.push(() => button.removeEventListener('click', onPrint));
}
