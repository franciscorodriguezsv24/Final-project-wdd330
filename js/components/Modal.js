/**
 * @file Modal — a focus-trapped dialog.
 *
 * Built on the a11y helpers rather than on <dialog>, so the focus restore and
 * the Escape behaviour are the same code path the rest of the app uses, and
 * the sheet animation is ours to control.
 */

import { el } from '../utils/dom.js';
import { trapFocus } from '../utils/a11y.js';
import { uid } from '../utils/id.js';
import { t } from '../utils/i18n.js';

/**
 * Open a modal.
 *
 * @param {object} config
 * @param {string} config.title
 * @param {Node|string} config.body
 * @param {{ label: string, variant?: string, value?: unknown, autofocus?: boolean }[]} [config.actions]
 * @param {boolean} [config.dismissible]
 * @returns {Promise<unknown>} the chosen action's value, or null if dismissed
 */
export function openModal(config) {
  const { title, body, actions = [], dismissible = true } = config;

  return new Promise((resolve) => {
    const titleId = uid('modal-title');
    let release = () => {};
    let settled = false;

    /** @param {unknown} value */
    const close = (value) => {
      if (settled) return;
      settled = true;
      release();
      root.remove();
      resolve(value);
    };

    const backdrop = el('button', {
      class: 'modal__backdrop',
      type: 'button',
      tabindex: '-1',
      'aria-label': t('action.close'),
      onClick: () => dismissible && close(null),
    });

    let autofocusTarget = null;

    const buttons = actions.map((action) => {
      const button = el('button', {
        class: `btn ${action.variant ? `btn--${action.variant}` : 'btn--secondary'}`,
        type: 'button',
        text: action.label,
        onClick: () => close(action.value ?? action.label),
      });
      if (action.autofocus) autofocusTarget = button;
      return button;
    });

    const sheet = el(
      'div',
      {
        class: 'modal__sheet',
        role: 'dialog',
        'aria-modal': 'true',
        'aria-labelledby': titleId,
      },
      [
        el('h2', { class: 'modal__title', id: titleId, text: title }),
        typeof body === 'string' ? el('p', { text: body }) : body,
        buttons.length ? el('div', { class: 'modal__actions' }, buttons) : null,
      ]
    );

    const root = el('div', { class: 'modal' }, [backdrop, sheet]);
    document.body.append(root);

    release = trapFocus(sheet, {
      onEscape: () => dismissible && close(null),
      initialFocus: autofocusTarget ?? undefined,
    });
  });
}

/**
 * A yes/no confirmation. Used before anything destructive — deleting an event,
 * releasing someone else's claim, erasing all data.
 *
 * @param {object} config
 * @param {string} config.title
 * @param {string} config.message
 * @param {string} [config.confirmLabel]
 * @param {string} [config.cancelLabel]
 * @param {boolean} [config.destructive]
 * @returns {Promise<boolean>}
 */
export async function confirmModal(config) {
  const result = await openModal({
    title: config.title,
    body: config.message,
    actions: [
      { label: config.cancelLabel ?? t('action.cancel'), value: false, variant: 'secondary' },
      {
        label: config.confirmLabel ?? t('action.confirm'),
        value: true,
        variant: config.destructive ? 'danger' : 'accent',
        autofocus: !config.destructive,
      },
    ],
  });
  return result === true;
}

/**
 * A single-field prompt — claiming an item, adding a walk-up arrival.
 *
 * @param {object} config
 * @param {string} config.title
 * @param {string} config.label
 * @param {string} [config.value]
 * @param {string} [config.type]
 * @param {string} [config.help]
 * @param {number} [config.min]
 * @param {number} [config.max]
 * @returns {Promise<string|null>}
 */
export async function promptModal(config) {
  const inputId = uid('prompt');

  const input = el('input', {
    id: inputId,
    type: config.type ?? 'text',
    value: config.value ?? '',
    min: config.min,
    max: config.max,
    required: true,
    autocomplete: 'off',
  });

  const form = el('div', { class: 'field', 'data-field': 'value' }, [
    el('label', { for: inputId, text: config.label }),
    input,
    config.help ? el('p', { class: 'field__help', text: config.help }) : null,
  ]);

  // Enter should submit, the way it would in a real form.
  input.addEventListener('keydown', (event) => {
    if (event.key !== 'Enter') return;
    event.preventDefault();
    const confirm = document.querySelector('.modal__actions .btn--accent');
    if (confirm instanceof HTMLElement) confirm.click();
  });

  const result = await openModal({
    title: config.title,
    body: form,
    actions: [
      { label: t('action.cancel'), value: null, variant: 'secondary' },
      { label: t('action.save'), value: '__submit__', variant: 'accent' },
    ],
  });

  if (result !== '__submit__') return null;
  const value = input.value.trim();
  return value === '' ? null : value;
}
