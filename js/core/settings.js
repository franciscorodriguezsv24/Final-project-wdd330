/**
 * @file settings.js — user preferences, and the theme they drive.
 *
 * This lives in `core` rather than in main.js on purpose. Views need to read
 * settings, and main.js needs to import views; if the helpers lived in main.js
 * the two would import each other. ES modules would in fact resolve that cycle
 * here, but only because of the exact order the dynamic import happens in —
 * which is a fragile thing to depend on. A leaf module has no such problem.
 */

import { STORAGE_KEYS, DEFAULT_SETTINGS } from '../config/constants.js';
import { store } from './Store.js';
import { bus, TOPICS } from './EventBus.js';

/**
 * Read settings, falling back to the defaults for anything missing.
 * @returns {typeof DEFAULT_SETTINGS}
 */
export function getSettings() {
  return { ...DEFAULT_SETTINGS, ...store.get(STORAGE_KEYS.settings, {}) };
}

/**
 * Persist a partial settings change and tell the app about it.
 * @param {Partial<typeof DEFAULT_SETTINGS>} changes
 * @returns {typeof DEFAULT_SETTINGS}
 */
export function saveSettings(changes) {
  const next = { ...getSettings(), ...changes };
  store.set(STORAGE_KEYS.settings, next);
  bus.emit(TOPICS.settingsChanged, next);
  return next;
}

/**
 * Apply a theme to the document.
 *
 * "system" removes the attribute entirely rather than resolving it to a value,
 * so the media query in themes.css stays in charge and the page keeps
 * following the OS if the user changes it while the tab is open.
 *
 * @param {'light'|'dark'|'system'} theme
 */
export function applyTheme(theme) {
  if (theme === 'light' || theme === 'dark') {
    document.documentElement.setAttribute('data-theme', theme);
  } else {
    document.documentElement.removeAttribute('data-theme');
  }

  const meta = document.querySelector('meta[name="theme-color"]');
  // Check-in mode is always dark chrome, so its theme-color must not be swapped.
  if (meta && document.body?.dataset.page !== 'checkin') {
    const dark =
      theme === 'dark' ||
      (theme === 'system' && window.matchMedia('(prefers-color-scheme: dark)').matches);
    meta.setAttribute('content', dark ? '#0B1220' : '#16305C');
  }
}
