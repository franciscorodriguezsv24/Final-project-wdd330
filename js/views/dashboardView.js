/**
 * @file dashboardView — the home screen.
 *
 * Orchestration only: it reads from repositories, asks services for forecasts,
 * and hands data to components. It never fetches, persists, or computes
 * business rules itself.
 */

import { qs, qsa, el, render, debounce } from '../utils/dom.js';
import { t, getLang } from '../utils/i18n.js';
import { announce, focusProgrammatically } from '../utils/a11y.js';
import { monthLabel } from '../utils/dateUtils.js';
import { eventRepository } from '../repositories/EventRepository.js';
import { attendeeRepositoryFor } from '../repositories/AttendeeRepository.js';
import { EVENT_TYPES } from '../config/constants.js';
import { WeatherService } from '../services/WeatherService.js';
import { eventCard } from '../components/EventCard.js';
import { skeletonCards } from '../components/Skeleton.js';
import { noEventsYet, noResults } from '../components/EmptyState.js';
import { bus, TOPICS } from '../core/EventBus.js';

/** @type {{ status: string, type: string, month: string, search: string, sort: string }} */
const query = { status: 'all', type: 'all', month: 'all', search: '', sort: 'date-asc' };

/** @type {Map<string, import('../services/WeatherService.js').Forecast>} */
let forecasts = new Map();

/** @type {(() => void)[]} */
const cleanups = [];

let grid;
let stateMount;
let countLabel;

export async function init() {
  grid = qs('#event-grid');
  stateMount = qs('#grid-state');
  countLabel = qs('#results-count');

  populateFilters();
  bindControls();

  // Paint skeletons immediately so the layout does not jump when data lands.
  render(grid, skeletonCards(4));

  renderResults();

  // Forecasts arrive after the first paint and only add rain badges, so the
  // grid is useful before the network answers — and stays useful if it never does.
  loadForecasts();

  cleanups.push(bus.on(TOPICS.eventsChanged, () => renderResults()));
  cleanups.push(bus.on(TOPICS.attendeesChanged, () => renderResults()));
  cleanups.push(bus.on(TOPICS.settingsChanged, () => renderResults()));
}

export function destroy() {
  cleanups.forEach((off) => off());
  cleanups.length = 0;
}

/** Fill the type and month dropdowns from real data. */
function populateFilters() {
  const typeSelect = qs('#filter-type');
  EVENT_TYPES.forEach((type) => {
    typeSelect.append(el('option', { value: type.id, text: t(type.labelKey) }));
  });

  const monthSelect = qs('#filter-month');
  eventRepository.availableMonths().forEach((month) => {
    const [year, monthNumber] = month.split('-').map(Number);
    monthSelect.append(
      el('option', { value: month, text: monthLabel(year, monthNumber - 1, getLang()) })
    );
  });
}

function bindControls() {
  // Status is a chip group: exactly one is pressed at a time.
  qsa('[data-filter="status"]').forEach((chip) => {
    const handler = () => {
      query.status = chip.dataset.value;
      qsa('[data-filter="status"]').forEach((other) => {
        other.setAttribute('aria-pressed', String(other === chip));
      });
      renderResults();
    };
    chip.addEventListener('click', handler);
    cleanups.push(() => chip.removeEventListener('click', handler));
  });

  ['type', 'month', 'sort'].forEach((key) => {
    const select = qs(`[data-filter="${key}"]`);
    if (!select) return;
    const handler = () => {
      query[key] = select.value;
      renderResults();
    };
    select.addEventListener('change', handler);
    cleanups.push(() => select.removeEventListener('change', handler));
  });

  // Debounced so typing does not re-render the grid on every keystroke.
  const search = qs('#search');
  const onSearch = debounce(() => {
    query.search = search.value;
    renderResults();
  }, 250);
  search.addEventListener('input', onSearch);
  cleanups.push(() => {
    onSearch.cancel();
    search.removeEventListener('input', onSearch);
  });
}

/** Build the card grid from the current query. */
function renderResults() {
  const results = eventRepository.query(query);
  const totalEvents = eventRepository.count();

  render(stateMount, []);

  if (results.length === 0) {
    render(grid, []);
    // "Nothing yet" and "your filter matched nothing" need different actions.
    render(stateMount, totalEvents === 0 ? noEventsYet() : noResults(clearFilters));
    countLabel.textContent = '';
    announce(totalEvents === 0 ? t('empty.noEvents.title') : t('empty.noResults.title'));
    return;
  }

  render(
    grid,
    results.map((event, index) =>
      eventCard(event, {
        index,
        going: eventRepository.headcountFor(event.id),
        waitlist: attendeeRepositoryFor(event.id).waitlist().length,
        forecast: forecasts.get(event.id),
      })
    )
  );

  const message = t('dashboard.resultCount', { count: results.length });
  countLabel.textContent = message;
  announce(message);
}

/** Fetch forecasts for the visible outdoor events, then re-render badges. */
async function loadForecasts() {
  try {
    forecasts = await WeatherService.forEvents(eventRepository.upcoming());
    if (forecasts.size > 0) renderResults();
  } catch (error) {
    // A missing forecast costs a badge, not the page, so it stays silent here.
    console.warn('Dashboard: forecasts unavailable.', error);
  }
}

function clearFilters() {
  query.status = 'all';
  query.type = 'all';
  query.month = 'all';
  query.sort = 'date-asc';
  query.search = '';

  qs('#search').value = '';
  qs('#filter-type').value = 'all';
  qs('#filter-month').value = 'all';
  qs('#filter-sort').value = 'date-asc';
  qsa('[data-filter="status"]').forEach((chip) => {
    chip.setAttribute('aria-pressed', String(chip.dataset.value === 'all'));
  });

  renderResults();
  // Focus the results region so a keyboard user is not dropped at the top.
  focusProgrammatically(grid);
}
