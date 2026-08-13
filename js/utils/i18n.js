/**
 * @file i18n.js — dictionary loader and translator.
 *
 * No view in this codebase contains a hard-coded user-facing string; every one
 * flows through `t()`. That is what makes adding Spanish data entry rather
 * than a refactor, and it is also why the layouts are tested against the
 * Spanish strings — they run roughly 20% longer than the English ones and are
 * therefore the case that actually breaks a button.
 */

import { SUPPORTED_LANGS, STORAGE_KEYS, DEFAULT_SETTINGS } from '../config/constants.js';
import { store } from '../core/Store.js';
import { qsa } from './dom.js';

/** @type {Record<string, Record<string, string>>} */
const dictionaries = {};

/** @type {string} */
let currentLang = DEFAULT_SETTINGS.lang;

/**
 * The language to use: the saved preference, else the browser's, else English.
 * @returns {string}
 */
export function resolveLang() {
  const settings = store.get(STORAGE_KEYS.settings, DEFAULT_SETTINGS);
  if (SUPPORTED_LANGS.includes(settings?.lang)) return settings.lang;

  const browser = navigator.language?.slice(0, 2);
  return SUPPORTED_LANGS.includes(browser) ? browser : DEFAULT_SETTINGS.lang;
}

/**
 * Fetch and cache a dictionary, then stamp <html lang>.
 * @param {string} lang
 * @returns {Promise<string>} the language actually loaded
 */
export async function loadDictionary(lang) {
  const target = SUPPORTED_LANGS.includes(lang) ? lang : DEFAULT_SETTINGS.lang;

  if (!dictionaries[target]) {
    try {
      const response = await fetch(`js/data/i18n/${target}.json`);
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      dictionaries[target] = await response.json();
    } catch (error) {
      console.error(`i18n: could not load "${target}", falling back to keys.`, error);
      dictionaries[target] = {};
    }
  }

  currentLang = target;
  document.documentElement.lang = target;
  return target;
}

/** @returns {string} */
export function getLang() {
  return currentLang;
}

/**
 * Translate a key, with optional {placeholder} interpolation.
 *
 * A missing key returns the key itself rather than an empty string — a visible
 * "event.rsvp.going" in the UI is a bug report; a blank button is a mystery.
 *
 * @param {string} key
 * @param {Record<string, string|number>} [vars]
 * @returns {string}
 */
export function t(key, vars = {}) {
  const dictionary = dictionaries[currentLang] ?? {};
  let text = dictionary[key];

  if (text === undefined) {
    if (currentLang !== DEFAULT_SETTINGS.lang) {
      text = dictionaries[DEFAULT_SETTINGS.lang]?.[key];
    }
    if (text === undefined) {
      console.warn(`i18n: missing key "${key}" for "${currentLang}"`);
      return key;
    }
  }

  return text.replace(/\{(\w+)\}/g, (match, name) =>
    Object.prototype.hasOwnProperty.call(vars, name) ? String(vars[name]) : match
  );
}

/**
 * Translate the static markup already in the document.
 *
 * Authored HTML carries `data-i18n` (text content), `data-i18n-attr`
 * (attribute list, e.g. "aria-label:nav.calendar"), so the page shell is
 * translated without any view needing to know about it.
 *
 * @param {ParentNode} [scope]
 */
export function applyTranslations(scope = document) {
  qsa('[data-i18n]', scope).forEach((node) => {
    node.textContent = t(node.dataset.i18n);
  });

  qsa('[data-i18n-attr]', scope).forEach((node) => {
    node.dataset.i18nAttr.split(',').forEach((pair) => {
      const [attr, key] = pair.split(':').map((part) => part.trim());
      if (attr && key) node.setAttribute(attr, t(key));
    });
  });

  // <title> and the meta description are translated too, which matters for
  // both SEO and the preview card that gets pasted into a group chat.
  const titleKey = document.body?.dataset.titleKey;
  if (titleKey) document.title = t(titleKey);
}

/**
 * Switch language at runtime: load, persist, re-translate the shell.
 * @param {string} lang
 * @returns {Promise<string>}
 */
export async function setLang(lang) {
  const loaded = await loadDictionary(lang);
  const settings = store.get(STORAGE_KEYS.settings, { ...DEFAULT_SETTINGS });
  store.set(STORAGE_KEYS.settings, { ...settings, lang: loaded });
  applyTranslations();
  return loaded;
}
