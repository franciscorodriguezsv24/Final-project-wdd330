/**
 * @file eventFormView — the three-step event builder.
 *
 * Holds the smart date check (holiday + collision), the venue autocomplete,
 * draft autosave to sessionStorage, and the live preview card.
 */

import { qs, el, render, debounce, delegate } from '../utils/dom.js';
import { t, getLang } from '../utils/i18n.js';
import { announce } from '../utils/a11y.js';
import { applyErrors } from '../utils/validate.js';
import { toDatetimeLocalValue, formatDate } from '../utils/dateUtils.js';
import { EVENT_TYPES, STORAGE_KEYS } from '../config/constants.js';
import { store } from '../core/Store.js';
import { EventModel } from '../models/EventModel.js';
import { eventRepository } from '../repositories/EventRepository.js';
import { assignmentRepositoryFor } from '../repositories/AssignmentRepository.js';
import { HolidayService } from '../services/HolidayService.js';
import { PlacesService } from '../services/PlacesService.js';
import { Autocomplete } from '../components/Autocomplete.js';
import { Stepper } from '../components/Stepper.js';
import { eventCard } from '../components/EventCard.js';
import { toast } from '../components/Toast.js';
import { getSettings } from '../core/settings.js';

/** @type {EventModel} */
let draft;
/** @type {Stepper} */
let stepper;
/** @type {Autocomplete} */
let autocomplete;
/** @type {string|null} the id being edited, or null when creating */
let editingId = null;
/** @type {(() => void)[]} */
const cleanups = [];

export async function init() {
  const params = new URLSearchParams(window.location.search);
  editingId = params.get('id');

  draft = loadDraft();
  populateTypes();
  buildStepper();
  bindForm();
  bindNeeds();
  setupAutocomplete();
  fillFormFromDraft();
  updatePreview();

  if (editingId) {
    qs('#builder-heading').textContent = t('builder.editHeading');
    qs('#save-event span').textContent = t('action.saveChanges');
  }
}

export function destroy() {
  autocomplete?.destroy();
  cleanups.forEach((off) => off());
  cleanups.length = 0;
}

/* -------------------------------------------------------------------------- */
/* Draft handling                                                             */
/* -------------------------------------------------------------------------- */

/**
 * Resume an edit, an autosaved draft, or start fresh — in that order.
 * @returns {EventModel}
 */
function loadDraft() {
  if (editingId) {
    const existing = eventRepository.find(editingId);
    if (existing) return existing;
  }

  const saved = store.get(STORAGE_KEYS.draft, null, true);
  if (saved) {
    announce(t('builder.draftRestored'));
    return new EventModel(saved);
  }

  return new EventModel({ capacity: getSettings().defaultCapacity });
}

/**
 * Autosave to sessionStorage on every change, so a dropped connection or an
 * accidental back gesture does not lose a half-finished event. Debounced so a
 * fast typist does not write on every keypress.
 */
const saveDraft = debounce(() => {
  // An edit in progress is already persisted; only new events need a draft.
  if (editingId) return;
  store.set(STORAGE_KEYS.draft, draft.toJSON(), true);
  const status = qs('#draft-status');
  if (status) status.textContent = t('builder.draftSaved');
}, 500);

/* -------------------------------------------------------------------------- */
/* Setup                                                                      */
/* -------------------------------------------------------------------------- */

function populateTypes() {
  const select = qs('#type');
  EVENT_TYPES.forEach((type) => {
    select.append(el('option', { value: type.id, text: t(type.labelKey) }));
  });
}

function buildStepper() {
  stepper = new Stepper({
    nav: qs('#stepper'),
    panels: [qs('#step-1'), qs('#step-2'), qs('#step-3')],
    // Forward movement validates; backward movement never does.
    canLeave: (from) => validateStep(from + 1),
  });

  const next = qs('#next-step');
  const prev = qs('#prev-step');

  const onNext = () => {
    if (stepper.next()) syncStepButtons();
  };
  const onPrev = () => {
    if (stepper.previous()) syncStepButtons();
  };

  next.addEventListener('click', onNext);
  prev.addEventListener('click', onPrev);
  cleanups.push(() => next.removeEventListener('click', onNext));
  cleanups.push(() => prev.removeEventListener('click', onPrev));

  // The stepper's own buttons can jump between steps too.
  const nav = qs('#stepper');
  const onNavClick = () => queueMicrotask(syncStepButtons);
  nav.addEventListener('click', onNavClick);
  cleanups.push(() => nav.removeEventListener('click', onNavClick));

  // #save-event is type="submit"; the form's submit handler owns saving.
  syncStepButtons();
}

/** Show Back / Next / Create according to which step is visible. */
function syncStepButtons() {
  qs('#prev-step').hidden = stepper.index === 0;
  qs('#next-step').hidden = stepper.isLast;
  qs('#save-event').hidden = !stepper.isLast;
}

function bindForm() {
  const form = qs('#event-form');

  const onInput = (event) => {
    const target = event.target;
    if (!target.name && target.id !== 'venue') return;

    switch (target.id) {
      case 'title':
        draft = draft.with({ title: target.value });
        break;
      case 'description':
        draft = draft.with({ description: target.value });
        break;
      case 'type':
        draft = draft.with({ type: target.value });
        break;
      case 'coverUrl':
        draft = draft.with({ coverUrl: target.value.trim() });
        break;
      case 'capacity':
        draft = draft.with({ capacity: Number(target.value) || 0 });
        break;
      case 'isOutdoor':
        draft = draft.with({ isOutdoor: target.checked });
        break;
      case 'start':
        draft = draft.with({ startISO: localToISO(target.value) });
        checkDate();
        break;
      case 'end':
        draft = draft.with({ endISO: localToISO(target.value) });
        break;
      case 'venue': {
        // Selecting from the listbox sets the input's value programmatically,
        // which means a `change` event still fires when the field later blurs.
        // Without this guard that echo would run the branch below and wipe the
        // coordinates we had just geocoded — the venue would look resolved but
        // carry no lat/lng, so no map and no forecast.
        const unchanged = target.value === draft.location.name;
        if (unchanged && draft.hasCoordinates) return;

        // Typing a name by hand is a supported path: the geocoder does not know
        // every church cultural hall, and the event must still be creatable.
        // Editing the text after a selection correctly discards the old
        // coordinates, because they no longer describe what is written.
        draft = draft.with({
          location: { name: target.value, address: '', lat: null, lng: null },
        });
        qs('#venue-resolved').hidden = true;
        break;
      }
      default:
        return;
    }

    saveDraft();
    updatePreview();
  };

  form.addEventListener('input', onInput);
  form.addEventListener('change', onInput);
  cleanups.push(() => {
    form.removeEventListener('input', onInput);
    form.removeEventListener('change', onInput);
  });

  const onSubmit = (event) => {
    event.preventDefault();
    handleSave();
  };
  form.addEventListener('submit', onSubmit);
  cleanups.push(() => form.removeEventListener('submit', onSubmit));
}

function setupAutocomplete() {
  const settings = getSettings();

  autocomplete = new Autocomplete({
    input: qs('#venue'),
    search: (queryText, signal) =>
      PlacesService.autocomplete(queryText, {
        countryCode: settings.country,
        lang: getLang(),
        signal,
      }),
    renderItem: (place) => ({ primary: place.name, secondary: place.formatted }),
    onSelect: (place) => {
      const location = PlacesService.toLocation(place);
      draft = draft.with({ location });
      qs('#venue').value = location.name;

      const resolved = qs('#venue-resolved');
      qs('#venue-resolved-text').textContent = location.address;
      resolved.hidden = false;

      announce(t('venue.selected', { name: location.name }));
      saveDraft();
      updatePreview();
    },
  });
}

function bindNeeds() {
  const addButton = qs('#add-need');
  const labelInput = qs('#need-label');
  const qtyInput = qs('#need-qty');

  const addNeed = () => {
    const label = labelInput.value.trim();
    if (!label) {
      labelInput.focus();
      return;
    }
    const qtyNeeded = Math.max(1, Number(qtyInput.value) || 1);

    draft = draft.with({ needs: [...draft.needs, { label, qtyNeeded, category: 'item' }] });
    labelInput.value = '';
    qtyInput.value = '1';
    labelInput.focus();

    renderNeeds();
    saveDraft();
    announce(t('builder.needAdded', { label }));
  };

  addButton.addEventListener('click', addNeed);
  cleanups.push(() => addButton.removeEventListener('click', addNeed));

  // Enter in the label field adds the item, the way it would in a real form.
  const onKeydown = (event) => {
    if (event.key !== 'Enter') return;
    event.preventDefault();
    addNeed();
  };
  labelInput.addEventListener('keydown', onKeydown);
  cleanups.push(() => labelInput.removeEventListener('keydown', onKeydown));

  cleanups.push(
    delegate(qs('#needs-list'), 'click', '[data-remove-need]', (_event, target) => {
      const index = Number(target.dataset.removeNeed);
      draft = draft.with({ needs: draft.needs.filter((_, i) => i !== index) });
      renderNeeds();
      saveDraft();
    })
  );

  renderNeeds();
}

/* -------------------------------------------------------------------------- */
/* Rendering                                                                  */
/* -------------------------------------------------------------------------- */

function fillFormFromDraft() {
  qs('#title').value = draft.title;
  qs('#description').value = draft.description;
  qs('#type').value = draft.type;
  qs('#coverUrl').value = draft.coverUrl;
  qs('#capacity').value = String(draft.capacity);
  qs('#isOutdoor').checked = draft.isOutdoor;
  qs('#venue').value = draft.location.name;

  if (draft.startISO) qs('#start').value = toDatetimeLocalValue(new Date(draft.startISO));
  if (draft.endISO) qs('#end').value = toDatetimeLocalValue(new Date(draft.endISO));

  if (draft.location.address) {
    qs('#venue-resolved-text').textContent = draft.location.address;
    qs('#venue-resolved').hidden = false;
  }

  renderNeeds();
  if (draft.startISO) checkDate();
}

function renderNeeds() {
  const list = qs('#needs-list');

  if (draft.needs.length === 0) {
    render(list, el('li', { class: 'muted', text: t('builder.noNeeds') }));
    return;
  }

  render(
    list,
    draft.needs.map((need, index) =>
      el('li', { class: 'assignment' }, [
        el('div', { class: 'assignment__text' }, [
          el('p', { class: 'assignment__label', text: need.label }),
          el('p', { class: 'assignment__sub', text: t('board.needed', { count: need.qtyNeeded }) }),
        ]),
        el('button', {
          class: 'btn btn--ghost btn--sm',
          type: 'button',
          text: t('action.remove'),
          dataset: { removeNeed: String(index) },
          'aria-label': t('builder.removeNeedLabel', { label: need.label }),
        }),
      ])
    )
  );
}

/** The preview card beside the form, rebuilt whenever the draft changes. */
function updatePreview() {
  const mount = qs('#preview-mount');
  const previewEvent = draft.title
    ? draft
    : draft.with({
        title: t('builder.untitled'),
        startISO: draft.startISO || new Date().toISOString(),
      });

  render(mount, eventCard(previewEvent, { index: 0, going: 0 }));
}

/* -------------------------------------------------------------------------- */
/* Smart date check                                                           */
/* -------------------------------------------------------------------------- */

/**
 * Cross-reference the chosen date against public holidays (an API array) and
 * against events already saved locally (a localStorage array).
 *
 * Every warning is advisory. The coordinator can acknowledge and continue —
 * the app advises, it does not veto.
 */
const checkDate = debounce(async () => {
  const mount = qs('#date-warnings');
  if (!draft.startISO) {
    render(mount, []);
    return;
  }

  const warnings = [];

  const collisions = eventRepository.findCollisions(draft.startISO, editingId);
  if (collisions.length > 0) {
    warnings.push(
      warning(
        t('warning.collision', {
          title: collisions[0].title,
          count: collisions.length,
        })
      )
    );
  }

  try {
    const { exact, nearby } = await HolidayService.checkDate(draft.startISO, getSettings().country);

    if (exact) {
      const alternative = HolidayService.suggestAlternative(draft.startISO, [exact, ...nearby]);
      warnings.push(
        warning(
          t('warning.holiday', { name: exact.localName }),
          alternative
            ? t('warning.trySaturday', { date: formatDate(alternative, getLang()) })
            : null
        )
      );
    } else if (nearby.length > 0) {
      warnings.push(warning(t('warning.nearHoliday', { name: nearby[0].localName }), null, 'info'));
    }
  } catch (error) {
    // Losing the holiday check must not block creating an event.
    console.warn('Holiday check unavailable.', error);
  }

  render(mount, warnings);
  if (warnings.length > 0) announce(t('warning.announce', { count: warnings.length }));
}, 400);

/**
 * @param {string} message
 * @param {string|null} [hint]
 * @param {'warning'|'info'} [variant]
 * @returns {HTMLElement}
 */
function warning(message, hint = null, variant = 'warning') {
  // 'info' uses the base .notice styling; only 'warning' adds a modifier, so
  // the class list must not end up with a dangling "notice--".
  const className = variant === 'warning' ? 'notice notice--warning' : 'notice';
  return el('div', { class: className }, [
    el('div', {}, [
      el('p', { text: message }),
      hint ? el('p', { class: 'muted', text: hint }) : null,
    ]),
  ]);
}

/* -------------------------------------------------------------------------- */
/* Validation and save                                                        */
/* -------------------------------------------------------------------------- */

/**
 * @param {1|2|3} step
 * @returns {boolean}
 */
function validateStep(step) {
  const result = draft.validateStep(step);
  const panel = qs(`#step-${step}`);
  const firstInvalid = applyErrors(panel, result, t);

  if (!result.valid) {
    firstInvalid?.focus();
    announce(t('error.fixFields'), 'assertive');
  }

  return result.valid;
}

function handleSave() {
  // Validate every step on submit, not just the visible one — a user can reach
  // step three without ever having filled step one correctly.
  for (const step of [1, 2, 3]) {
    if (!draft.validateStep(step).valid) {
      stepper.goTo(step - 1);
      syncStepButtons();
      validateStep(step);
      return;
    }
  }

  const saved = eventRepository.save(draft);

  // Seed the assignment board from the needs captured in step three.
  if (saved.needs.length > 0) {
    assignmentRepositoryFor(saved.id).seedFromNeeds(saved.needs);
  }

  store.remove(STORAGE_KEYS.draft, true);
  toast(t(editingId ? 'builder.saved' : 'builder.created'), { variant: 'success' });

  window.location.href = `event.html?id=${encodeURIComponent(saved.id)}`;
}

/**
 * An <input type="datetime-local"> value is local wall time with no zone. It
 * is stored as a full ISO string so every other module can rely on one format.
 * @param {string} value
 * @returns {string}
 */
function localToISO(value) {
  if (!value) return '';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? '' : date.toISOString();
}
