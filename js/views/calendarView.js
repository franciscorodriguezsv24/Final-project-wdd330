/**
 * @file calendarView — a month grid built by hand from Date arithmetic.
 *
 * No calendar library. The grid is always 42 cells so it never reflows between
 * a five-row and a six-row month, and the whole thing is one composite widget
 * with roving tabindex: Tab enters and leaves it once, arrows move within it.
 */

import { qs, el, render } from '../utils/dom.js';
import { t, getLang } from '../utils/i18n.js';
import { announce } from '../utils/a11y.js';
import {
  buildMonthGrid,
  weekdayNames,
  monthLabel,
  toLocalDateKey,
  addDays,
  parseLocalDate,
} from '../utils/dateUtils.js';
import { eventRepository } from '../repositories/EventRepository.js';
import { HolidayService } from '../services/HolidayService.js';
import { eventCard } from '../components/EventCard.js';
import { emptyState } from '../components/EmptyState.js';
import { bus, TOPICS } from '../core/EventBus.js';
import { getSettings } from '../core/settings.js';

let cursor = new Date();
let selectedKey = toLocalDateKey(new Date());
/** @type {Map<string, import('../services/HolidayService.js').Holiday>} */
let holidays = new Map();
/** @type {Map<string, import('../models/EventModel.js').EventModel[]>} */
let eventsByDate = new Map();
/** @type {(() => void)[]} */
const cleanups = [];

export async function init() {
  renderWeekdays();
  eventsByDate = eventRepository.groupedByDate();

  renderMonth();
  renderSelectedDay();
  bindControls();

  // Holidays arrive after the grid is already usable, then shade it in place.
  await loadHolidays();

  cleanups.push(
    bus.on(TOPICS.eventsChanged, () => {
      eventsByDate = eventRepository.groupedByDate();
      renderMonth();
      renderSelectedDay();
    })
  );
}

export function destroy() {
  cleanups.forEach((off) => off());
  cleanups.length = 0;
}

function renderWeekdays() {
  render(
    qs('#weekday-row'),
    weekdayNames(getLang()).map((name) => el('span', { text: name }))
  );
}

async function loadHolidays() {
  holidays = await HolidayService.mapForYear(cursor.getFullYear(), getSettings().country);
  renderMonth();
}

/**
 * @param {'next'|'prev'|null} [direction] drives the slide animation
 */
function renderMonth(direction = null) {
  const year = cursor.getFullYear();
  const month = cursor.getMonth();

  qs('#month-heading').textContent = monthLabel(year, month, getLang());

  const grid = qs('#calendar-grid');
  const cells = buildMonthGrid(year, month).map((day) => dayCell(day));

  render(grid, cells);

  if (direction) {
    grid.dataset.direction = direction;
    // Clear the attribute after the animation so re-rendering can retrigger it.
    grid.addEventListener('animationend', () => delete grid.dataset.direction, { once: true });
  }
}

/**
 * @param {{ date: Date, key: string, dayOfMonth: number, outside: boolean, isToday: boolean }} day
 * @returns {HTMLElement}
 */
function dayCell(day) {
  const dayEvents = eventsByDate.get(day.key) ?? [];
  const holiday = holidays.get(day.key);
  const isSelected = day.key === selectedKey;

  const dots = el(
    'span',
    { class: 'calendar__dots' },
    dayEvents
      .slice(0, 4)
      .map((event) => el('span', { class: 'calendar__dot', dataset: { type: event.type } }))
  );

  // The accessible name carries everything the visual cell conveys: the date,
  // how many events, and whether it is a holiday.
  const labelParts = [
    new Intl.DateTimeFormat(getLang() === 'es' ? 'es-SV' : 'en-US', {
      weekday: 'long',
      day: 'numeric',
      month: 'long',
    }).format(day.date),
  ];
  if (dayEvents.length > 0) labelParts.push(t('calendar.eventCount', { count: dayEvents.length }));
  if (holiday) labelParts.push(holiday.localName);

  return el(
    'button',
    {
      class: 'calendar__day',
      type: 'button',
      role: 'gridcell',
      // Roving tabindex: only the selected cell is in the tab order.
      tabindex: isSelected ? '0' : '-1',
      'aria-pressed': String(isSelected),
      'aria-label': labelParts.join('. '),
      dataset: {
        date: day.key,
        outside: String(day.outside),
        today: String(day.isToday),
        holiday: String(Boolean(holiday)),
      },
    },
    [el('span', { text: String(day.dayOfMonth) }), dots]
  );
}

function bindControls() {
  const grid = qs('#calendar-grid');

  const onGridClick = (clickEvent) => {
    const cell = clickEvent.target.closest('.calendar__day');
    if (!cell) return;
    select(cell.dataset.date);
  };
  grid.addEventListener('click', onGridClick);
  cleanups.push(() => grid.removeEventListener('click', onGridClick));

  const onGridKeydown = (keyEvent) => {
    const cell = keyEvent.target.closest('.calendar__day');
    if (!cell) return;

    const current = parseLocalDate(cell.dataset.date);
    let target = null;

    switch (keyEvent.key) {
      case 'ArrowRight':
        target = addDays(current, 1);
        break;
      case 'ArrowLeft':
        target = addDays(current, -1);
        break;
      case 'ArrowDown':
        target = addDays(current, 7);
        break;
      case 'ArrowUp':
        target = addDays(current, -7);
        break;
      case 'Home':
        target = new Date(current.getFullYear(), current.getMonth(), 1);
        break;
      case 'End':
        target = new Date(current.getFullYear(), current.getMonth() + 1, 0);
        break;
      case 'PageUp':
        changeMonth(-1);
        return;
      case 'PageDown':
        changeMonth(1);
        return;
      default:
        return;
    }

    keyEvent.preventDefault();

    // Arrowing off the edge of the month follows through to the next one,
    // which is what makes the grid feel like a calendar and not a table.
    if (target.getMonth() !== cursor.getMonth() || target.getFullYear() !== cursor.getFullYear()) {
      const direction = target > current ? 'next' : 'prev';
      cursor = new Date(target.getFullYear(), target.getMonth(), 1);
      selectedKey = toLocalDateKey(target);
      renderMonth(direction);
      renderSelectedDay();
      loadHolidays();
    } else {
      select(toLocalDateKey(target));
    }

    focusSelected();
  };
  grid.addEventListener('keydown', onGridKeydown);
  cleanups.push(() => grid.removeEventListener('keydown', onGridKeydown));

  const prev = qs('#prev-month');
  const next = qs('#next-month');
  const today = qs('#today-btn');

  const onPrev = () => changeMonth(-1);
  const onNext = () => changeMonth(1);
  const onToday = () => {
    cursor = new Date();
    selectedKey = toLocalDateKey(new Date());
    renderMonth();
    renderSelectedDay();
    loadHolidays();
    focusSelected();
  };

  prev.addEventListener('click', onPrev);
  next.addEventListener('click', onNext);
  today.addEventListener('click', onToday);
  cleanups.push(() => prev.removeEventListener('click', onPrev));
  cleanups.push(() => next.removeEventListener('click', onNext));
  cleanups.push(() => today.removeEventListener('click', onToday));
}

/** @param {number} delta months */
function changeMonth(delta) {
  cursor = new Date(cursor.getFullYear(), cursor.getMonth() + delta, 1);
  renderMonth(delta > 0 ? 'next' : 'prev');
  announce(monthLabel(cursor.getFullYear(), cursor.getMonth(), getLang()));
  loadHolidays();
}

/** @param {string} dateKey */
function select(dateKey) {
  selectedKey = dateKey;
  renderMonth();
  renderSelectedDay();
}

function focusSelected() {
  const cell = qs(`.calendar__day[data-date="${selectedKey}"]`);
  cell?.focus();
}

/** Render the list of events for the selected day below the grid. */
function renderSelectedDay() {
  const list = qs('#day-events');
  const stateMount = qs('#day-state');
  const dayEvents = eventsByDate.get(selectedKey) ?? [];
  const holiday = holidays.get(selectedKey);

  const heading = new Intl.DateTimeFormat(getLang() === 'es' ? 'es-SV' : 'en-US', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
  }).format(parseLocalDate(selectedKey));

  qs('#day-events-heading').textContent = heading;
  qs('#day-count').textContent = holiday
    ? holiday.localName
    : t('calendar.eventCount', { count: dayEvents.length });

  render(stateMount, []);

  if (dayEvents.length === 0) {
    render(list, []);
    render(
      stateMount,
      emptyState({
        icon: 'calendar',
        title: t('calendar.nothingPlanned'),
        message: holiday ? t('calendar.holidayNote', { name: holiday.localName }) : undefined,
        action: { label: t('action.createHere'), href: 'new-event.html' },
      })
    );
    return;
  }

  render(
    list,
    dayEvents.map((item, index) =>
      eventCard(item, { index, going: eventRepository.headcountFor(item.id) })
    )
  );

  announce(t('calendar.dayAnnounce', { day: heading, count: dayEvents.length }));
}
