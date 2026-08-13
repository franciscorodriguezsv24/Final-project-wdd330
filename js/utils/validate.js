/**
 * @file validate.js — field rules plus a form-level result object.
 *
 * Rules are small predicates that return an error key (not a message), so the
 * i18n layer decides the wording. Views never build error strings themselves.
 */

import { isValidISO } from './dateUtils.js';

/**
 * The shape every validation returns.
 * @typedef {{ valid: boolean, errors: Record<string, string> }} ValidationResult
 */

export const rules = {
  /** @param {unknown} value */
  required(value) {
    if (value === null || value === undefined) return 'error.required';
    if (typeof value === 'string' && value.trim() === '') return 'error.required';
    if (Array.isArray(value) && value.length === 0) return 'error.required';
    return null;
  },

  /** @param {number} min */
  minLength(min) {
    return (value) =>
      typeof value === 'string' && value.trim().length < min ? 'error.tooShort' : null;
  },

  /** @param {number} max */
  maxLength(max) {
    return (value) => (typeof value === 'string' && value.length > max ? 'error.tooLong' : null);
  },

  /** @param {unknown} value */
  isoDate(value) {
    return isValidISO(value) ? null : 'error.invalidDate';
  },

  /** @param {number} [min] @param {number} [max] */
  numberBetween(min, max) {
    return (value) => {
      if (value === '' || value === null || value === undefined) return null;
      const num = Number(value);
      if (Number.isNaN(num)) return 'error.notANumber';
      if (min !== undefined && num < min) return 'error.tooSmall';
      if (max !== undefined && num > max) return 'error.tooLarge';
      return null;
    };
  },

  /** @param {string[]} allowed */
  oneOf(allowed) {
    return (value) => (allowed.includes(value) ? null : 'error.invalidChoice');
  },

  /**
   * Cross-field: the end of an event cannot precede its start.
   * @param {string} startKey
   */
  afterField(startKey) {
    return (value, allValues) => {
      if (!value) return null;
      const start = allValues[startKey];
      if (!isValidISO(start) || !isValidISO(value)) return null;
      return new Date(value) > new Date(start) ? null : 'error.endBeforeStart';
    };
  },
};

/**
 * Run a schema of rules over a set of values.
 *
 * @param {Record<string, unknown>} values
 * @param {Record<string, Function[]>} schema field name → array of rules
 * @returns {ValidationResult}
 */
export function validate(values, schema) {
  const errors = {};

  Object.entries(schema).forEach(([field, fieldRules]) => {
    for (const rule of fieldRules) {
      const errorKey = rule(values[field], values);
      if (errorKey) {
        // First failing rule wins — showing one clear reason beats showing three.
        errors[field] = errorKey;
        break;
      }
    }
  });

  return { valid: Object.keys(errors).length === 0, errors };
}

/**
 * Wire a validation result into the DOM: mark invalid fields, fill their error
 * text, and point aria-describedby at it so a screen reader announces the
 * reason rather than just "invalid entry".
 *
 * @param {HTMLElement} scope
 * @param {ValidationResult} result
 * @param {(key: string) => string} t translator
 * @returns {HTMLElement|null} the first invalid control, for focusing
 */
export function applyErrors(scope, result, t) {
  let firstInvalid = null;

  scope.querySelectorAll('[data-field]').forEach((wrapper) => {
    const name = wrapper.dataset.field;
    const control = wrapper.querySelector('input, select, textarea');
    const errorNode = wrapper.querySelector('.field__error');
    const errorKey = result.errors[name];

    if (errorKey) {
      wrapper.dataset.invalid = 'true';
      if (control) {
        control.setAttribute('aria-invalid', 'true');
        if (errorNode?.id) control.setAttribute('aria-describedby', errorNode.id);
        if (!firstInvalid) firstInvalid = control;
      }
      if (errorNode) {
        const label = errorNode.querySelector('[data-error-text]') ?? errorNode;
        label.textContent = t(errorKey);
      }
    } else {
      wrapper.dataset.invalid = 'false';
      control?.removeAttribute('aria-invalid');
    }
  });

  return firstInvalid;
}

/**
 * Guard against a coordinator adding "Maria" twice by accident while still
 * allowing two genuinely different Marias — the caller confirms rather than
 * the app silently refusing.
 *
 * @param {string} candidate
 * @param {string[]} existing
 * @returns {string|null} the near-duplicate that was found, if any
 */
export function findNearDuplicate(candidate, existing) {
  const normalize = (value) =>
    value
      .trim()
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '') // strip combining marks: "José" ≈ "Jose"
      .replace(/\s+/g, ' ');

  const target = normalize(candidate);
  if (!target) return null;
  return existing.find((name) => normalize(name) === target) ?? null;
}
