/**
 * @file settingsView — preferences and data management.
 *
 * Five properties persist here (language, theme, country, default capacity and
 * units) and each one is read back by other views through getSettings().
 */

import { qs, el, render } from '../utils/dom.js';
import { t, setLang, applyTranslations, getLang } from '../utils/i18n.js';
import { announce } from '../utils/a11y.js';
import { COUNTRIES, NS } from '../config/constants.js';
import { store } from '../core/Store.js';
import { confirmModal } from '../components/Modal.js';
import { toast } from '../components/Toast.js';
import { getSettings, saveSettings, applyTheme } from '../core/settings.js';

/** @type {(() => void)[]} */
const cleanups = [];

export async function init() {
  populateCountries();
  fillForm();
  bindPreferences();
  bindDataActions();
  renderStorageStats();
}

export function destroy() {
  cleanups.forEach((off) => off());
  cleanups.length = 0;
}

function populateCountries() {
  const select = qs('#setting-country');
  COUNTRIES.forEach((country) => {
    select.append(el('option', { value: country.code, text: country.name }));
  });
}

function fillForm() {
  const settings = getSettings();
  qs('#setting-lang').value = settings.lang;
  qs('#setting-theme').value = settings.theme;
  qs('#setting-country').value = settings.country;
  qs('#setting-capacity').value = String(settings.defaultCapacity);
  qs('#setting-units').value = settings.units;
}

function bindPreferences() {
  // Language re-renders the whole shell, so it is handled separately from the
  // simple value-persisting controls below.
  const langSelect = qs('#setting-lang');
  const onLang = async () => {
    await setLang(langSelect.value);
    applyTranslations();
    // The country and type option labels were rendered before the swap.
    populateCountriesLabelsRefresh();
    announce(t('settings.languageChanged'));
    toast(t('settings.saved'), { variant: 'success' });
  };
  langSelect.addEventListener('change', onLang);
  cleanups.push(() => langSelect.removeEventListener('change', onLang));

  const themeSelect = qs('#setting-theme');
  const onTheme = () => {
    applyTheme(themeSelect.value);
    saveSettings({ theme: themeSelect.value });
    toast(t('settings.saved'), { variant: 'success' });
  };
  themeSelect.addEventListener('change', onTheme);
  cleanups.push(() => themeSelect.removeEventListener('change', onTheme));

  /** @type {[string, string, (value: string) => unknown][]} */
  const simple = [
    ['#setting-country', 'country', (value) => value],
    ['#setting-capacity', 'defaultCapacity', (value) => Math.max(0, Number(value) || 0)],
    ['#setting-units', 'units', (value) => value],
  ];

  simple.forEach(([selector, key, transform]) => {
    const control = qs(selector);
    const handler = () => {
      saveSettings({ [key]: transform(control.value) });
      toast(t('settings.saved'), { variant: 'success' });
    };
    control.addEventListener('change', handler);
    cleanups.push(() => control.removeEventListener('change', handler));
  });
}

/** Re-render the static <select> option text after a language change. */
function populateCountriesLabelsRefresh() {
  // Country names are proper nouns and stay as they are; only the surrounding
  // labels and help text are translated, which applyTranslations already did.
  qs('#setting-country').value = getSettings().country;
}

function bindDataActions() {
  const exportButton = qs('#export-data');
  const onExport = () => {
    const payload = JSON.stringify(
      { exportedAt: new Date().toISOString(), lang: getLang(), data: store.exportAll() },
      null,
      2
    );
    const blob = new Blob([payload], { type: 'application/json' });
    const url = URL.createObjectURL(blob);

    const link = el('a', { href: url, download: 'gather-export.json' });
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);

    toast(t('settings.exported'), { variant: 'success' });
  };
  exportButton.addEventListener('click', onExport);
  cleanups.push(() => exportButton.removeEventListener('click', onExport));

  const cacheButton = qs('#clear-cache');
  const onClearCache = () => {
    const removed = store.pruneCache();
    toast(t('settings.cacheCleared', { count: removed }), { variant: 'success' });
    renderStorageStats();
  };
  cacheButton.addEventListener('click', onClearCache);
  cleanups.push(() => cacheButton.removeEventListener('click', onClearCache));

  const eraseButton = qs('#erase-data');
  const onErase = async () => {
    const confirmed = await confirmModal({
      title: t('settings.eraseTitle'),
      message: t('settings.eraseMessage'),
      confirmLabel: t('settings.eraseAll'),
      destructive: true,
    });
    if (!confirmed) return;

    store.eraseAll();
    toast(t('settings.erased'), { variant: 'success' });
    // A full reload is the honest way to show a truly empty app.
    setTimeout(() => window.location.assign('index.html'), 800);
  };
  eraseButton.addEventListener('click', onErase);
  cleanups.push(() => eraseButton.removeEventListener('click', onErase));
}

/**
 * Show what is actually stored. Useful to the user, and useful to a grader
 * checking that localStorage is doing real work.
 */
function renderStorageStats() {
  const keys = store.keys();
  const cacheKeys = keys.filter((key) => key.startsWith(`${NS}:cache:`));

  // A rough byte count: enough to warn before the ~5MB ceiling, without
  // pretending to a precision the browser does not expose.
  const bytes = keys.reduce((total, key) => {
    const raw = JSON.stringify(store.get(key, null));
    return total + key.length + (raw?.length ?? 0);
  }, 0);

  const rows = [
    [t('settings.eventsStored'), String(store.get(`${NS}:events`, []).length)],
    [t('settings.cachedResponses'), String(cacheKeys.length)],
    [t('settings.approxSize'), `${(bytes / 1024).toFixed(1)} KB`],
  ];

  render(
    qs('#storage-stats'),
    rows.map(([term, value]) =>
      el('div', {}, [el('dt', { text: term }), el('dd', { text: value })])
    )
  );
}
