/**
 * @file main.js — the single entry point every page loads.
 *
 * Gather is a multi-page application, so there is no client-side router. Each
 * document declares which view it is with `data-page`, and this module boots
 * exactly that one. Views are imported dynamically, so the dashboard never
 * downloads the check-in code.
 */

import { bus, TOPICS } from './core/EventBus.js';
import { getSettings, saveSettings, applyTheme } from './core/settings.js';
import { loadDictionary, applyTranslations, resolveLang } from './utils/i18n.js';
import { qsa } from './utils/dom.js';
import { initToastBridge } from './components/Toast.js';

/**
 * Which module owns each page. The keys match `body[data-page]`.
 * @type {Record<string, () => Promise<{ init: () => void|Promise<void>, destroy?: () => void }>>}
 */
const VIEWS = {
  dashboard: () => import('./views/dashboardView.js'),
  'event-form': () => import('./views/eventFormView.js'),
  'event-detail': () => import('./views/eventDetailView.js'),
  calendar: () => import('./views/calendarView.js'),
  checkin: () => import('./views/checkinView.js'),
  report: () => import('./views/reportView.js'),
  settings: () => import('./views/settingsView.js'),
};

/** Wire the app-bar theme button present on most pages. */
function initThemeToggle() {
  qsa('[data-action="toggle-theme"]').forEach((button) => {
    button.addEventListener('click', () => {
      const order = ['system', 'light', 'dark'];
      const current = getSettings().theme;
      const next = order[(order.indexOf(current) + 1) % order.length];
      applyTheme(next);
      saveSettings({ theme: next });
      bus.emit(TOPICS.toast, { message: `Theme: ${next}` });
    });
  });
}

/**
 * Mark the current page in both navigations.
 *
 * The static HTML already carries aria-current, but this keeps the two in sync
 * if a page is ever copied without updating it.
 */
function markCurrentNav() {
  const here = window.location.pathname.split('/').pop() || 'index.html';
  qsa('.rail__link, .tabbar__link, .tabbar__create').forEach((link) => {
    const target = link.getAttribute('href');
    if (target === here) link.setAttribute('aria-current', 'page');
    else link.removeAttribute('aria-current');
  });
}

/** Boot the page. */
async function start() {
  const page = document.body?.dataset.page;

  // Language and theme come first: every view renders translated strings, and
  // the theme must settle before anything animates in.
  await loadDictionary(resolveLang());
  applyTheme(getSettings().theme);
  applyTranslations();

  initToastBridge();
  initThemeToggle();
  markCurrentNav();

  const loadView = VIEWS[page];
  // 404 and About are pure static documents with no view module.
  if (!loadView) return;

  try {
    const view = await loadView();
    await view.init();

    // Give the view a chance to release listeners and abort requests. Only
    // pagehide is reliable on mobile Safari, where a backgrounded tab may
    // never fire unload at all.
    window.addEventListener('pagehide', () => view.destroy?.(), { once: true });
  } catch (error) {
    console.error(`Failed to start the "${page}" view.`, error);
    bus.emit(TOPICS.toast, {
      message: 'Something went wrong loading this page. Try refreshing.',
      variant: 'error',
    });
  }
}

// The module is deferred by default, but DOMContentLoaded may already have
// fired if this file is cached, so both paths are covered.
if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', start, { once: true });
} else {
  start();
}
