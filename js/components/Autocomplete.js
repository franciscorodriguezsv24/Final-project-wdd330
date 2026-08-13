/**
 * @file Autocomplete — an accessible combobox for venue search.
 *
 * Implements the ARIA Authoring Practices combobox-with-listbox pattern rather
 * than an approximation of it:
 *
 *   - the input keeps DOM focus at all times; selection is communicated with
 *     aria-activedescendant, never by moving focus into the list
 *   - Up/Down move the active option and wrap, Enter commits, Escape closes
 *   - aria-expanded reflects the popup state, and the listbox is referenced by
 *     aria-controls
 *
 * Requests are debounced and the previous one is aborted, so only the newest
 * keystroke is ever in flight.
 */

import { el, debounce } from '../utils/dom.js';
import { uid } from '../utils/id.js';
import { announce } from '../utils/a11y.js';
import { t } from '../utils/i18n.js';

export class Autocomplete {
  /**
   * @param {object} config
   * @param {HTMLInputElement} config.input
   * @param {(query: string, signal: AbortSignal) => Promise<object[]>} config.search
   * @param {(item: object) => { primary: string, secondary?: string }} config.renderItem
   * @param {(item: object) => void} config.onSelect
   * @param {number} [config.minChars]
   * @param {number} [config.debounceMs]
   */
  constructor(config) {
    this.input = config.input;
    this.search = config.search;
    this.renderItem = config.renderItem;
    this.onSelect = config.onSelect;
    this.minChars = config.minChars ?? 3;

    /** @type {object[]} */
    this.results = [];
    this.activeIndex = -1;
    /** @type {AbortController|null} */
    this.controller = null;

    this.listId = uid('ac-list');
    this.list = el('ul', {
      class: 'autocomplete__list',
      id: this.listId,
      role: 'listbox',
      hidden: true,
    });

    this.#setupInput();
    this.input.after(this.list);

    this.runSearch = debounce((query) => this.#performSearch(query), config.debounceMs ?? 320);
    this.#bindEvents();
  }

  #setupInput() {
    this.input.setAttribute('role', 'combobox');
    this.input.setAttribute('aria-expanded', 'false');
    this.input.setAttribute('aria-controls', this.listId);
    this.input.setAttribute('aria-autocomplete', 'list');
    this.input.setAttribute('autocomplete', 'off');
    this.input.setAttribute('autocapitalize', 'off');
    this.input.setAttribute('spellcheck', 'false');
  }

  #bindEvents() {
    this.onInput = () => {
      const query = this.input.value.trim();
      if (query.length < this.minChars) {
        this.runSearch.cancel();
        this.close();
        return;
      }
      this.runSearch(query);
    };

    this.onKeydown = (event) => {
      switch (event.key) {
        case 'ArrowDown':
          event.preventDefault();
          this.#move(1);
          break;
        case 'ArrowUp':
          event.preventDefault();
          this.#move(-1);
          break;
        case 'Enter':
          if (this.activeIndex >= 0 && !this.list.hidden) {
            event.preventDefault();
            this.#commit(this.activeIndex);
          }
          break;
        case 'Escape':
          if (!this.list.hidden) {
            event.stopPropagation();
            this.close();
          }
          break;
        case 'Home':
          if (!this.list.hidden) {
            event.preventDefault();
            this.#setActive(0);
          }
          break;
        case 'End':
          if (!this.list.hidden) {
            event.preventDefault();
            this.#setActive(this.results.length - 1);
          }
          break;
        default:
          break;
      }
    };

    // A blur that lands inside the list is a click on an option, not a real
    // dismissal, so the close is deferred by a tick to let the click land.
    this.onBlur = () => setTimeout(() => this.close(), 150);

    // Pointer users get the same commit path as keyboard users.
    this.onListClick = (event) => {
      const option = event.target.closest('[role="option"]');
      if (!option) return;
      this.#commit(Number(option.dataset.index));
    };

    this.input.addEventListener('input', this.onInput);
    this.input.addEventListener('keydown', this.onKeydown);
    this.input.addEventListener('blur', this.onBlur);
    this.list.addEventListener('mousedown', (event) => event.preventDefault());
    this.list.addEventListener('click', this.onListClick);
  }

  /** @param {string} query */
  async #performSearch(query) {
    this.controller?.abort();
    this.controller = new AbortController();

    try {
      const results = await this.search(query, this.controller.signal);
      // A late response from a superseded request must not overwrite the list.
      if (this.controller.signal.aborted) return;
      this.results = results ?? [];
      this.#renderList();
    } catch (error) {
      if (error?.name === 'AbortError' || this.controller.signal.aborted) return;
      this.results = [];
      this.close();
      announce(t('venue.searchFailed'), 'assertive');
    }
  }

  #renderList() {
    this.list.replaceChildren();
    this.activeIndex = -1;

    if (this.results.length === 0) {
      this.close();
      announce(t('venue.noResults'));
      return;
    }

    this.results.forEach((item, index) => {
      const { primary, secondary } = this.renderItem(item);
      const option = el(
        'li',
        {
          class: 'autocomplete__option',
          id: `${this.listId}-opt-${index}`,
          role: 'option',
          'aria-selected': 'false',
          dataset: { index: String(index) },
        },
        [el('strong', { text: primary }), secondary ? document.createTextNode(secondary) : null]
      );
      this.list.append(option);
    });

    this.open();
    announce(t('venue.resultsFound', { count: this.results.length }));
  }

  /** @param {number} delta */
  #move(delta) {
    if (this.list.hidden) {
      if (this.results.length > 0) this.open();
      else return;
    }
    const count = this.results.length;
    if (count === 0) return;
    // Wrapping means Up from the first option lands on the last, which is what
    // the APG pattern specifies and what keyboard users expect.
    const next = (this.activeIndex + delta + count) % count;
    this.#setActive(next);
  }

  /** @param {number} index */
  #setActive(index) {
    const options = [...this.list.children];
    options.forEach((option, i) => option.setAttribute('aria-selected', String(i === index)));

    this.activeIndex = index;
    const active = options[index];
    if (!active) return;

    this.input.setAttribute('aria-activedescendant', active.id);
    active.scrollIntoView({ block: 'nearest' });
  }

  /** @param {number} index */
  #commit(index) {
    const item = this.results[index];
    if (!item) return;
    this.onSelect(item);
    this.close();
  }

  open() {
    this.list.hidden = false;
    this.input.setAttribute('aria-expanded', 'true');
  }

  close() {
    this.list.hidden = true;
    this.input.setAttribute('aria-expanded', 'false');
    this.input.removeAttribute('aria-activedescendant');
    this.activeIndex = -1;
  }

  /** Remove every listener and abort any in-flight request. */
  destroy() {
    this.runSearch.cancel();
    this.controller?.abort();
    this.input.removeEventListener('input', this.onInput);
    this.input.removeEventListener('keydown', this.onKeydown);
    this.input.removeEventListener('blur', this.onBlur);
    this.list.remove();
  }
}
