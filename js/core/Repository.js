/**
 * @file Repository — the base class every collection extends.
 *
 * A repository is the bridge between models and the Store. It owns CRUD over
 * one localStorage key, hydrates raw JSON back into model instances, and
 * publishes a change on the EventBus after every write so that any mounted
 * view re-renders without views ever importing one another.
 */

import { store } from './Store.js';
import { bus } from './EventBus.js';

/**
 * @template {{ id: string, toJSON: () => object }} TModel
 */
export class Repository {
  /**
   * @param {object} config
   * @param {string} config.key localStorage key this repository owns
   * @param {string} config.topic EventBus topic published after every write
   * @param {(raw: object) => TModel} config.hydrate raw JSON → model instance
   */
  constructor({ key, topic, hydrate }) {
    this.key = key;
    this.topic = topic;
    this.hydrate = hydrate;
  }

  /**
   * Every record, as model instances.
   * @returns {TModel[]}
   */
  all() {
    const raw = store.get(this.key, []);
    if (!Array.isArray(raw)) return [];
    return raw
      .map((item) => {
        try {
          return this.hydrate(item);
        } catch (error) {
          // One malformed record must not take down the whole collection.
          console.warn('Repository: skipping unreadable record.', error);
          return null;
        }
      })
      .filter(Boolean);
  }

  /**
   * @param {string} id
   * @returns {TModel|null}
   */
  find(id) {
    return this.all().find((item) => item.id === id) ?? null;
  }

  /**
   * @param {(item: TModel) => boolean} predicate
   * @returns {TModel[]}
   */
  where(predicate) {
    return this.all().filter(predicate);
  }

  /** @returns {number} */
  count() {
    return this.all().length;
  }

  /**
   * Insert a new record.
   * @param {TModel} model
   * @returns {TModel}
   */
  add(model) {
    const items = this.all();
    items.push(model);
    this.#persist(items);
    this.emitChange('add', model.id);
    return model;
  }

  /**
   * Replace an existing record, matched by id.
   * @param {TModel} model
   * @returns {TModel}
   */
  update(model) {
    const items = this.all();
    const index = items.findIndex((item) => item.id === model.id);
    if (index === -1) return this.add(model);
    items[index] = model;
    this.#persist(items);
    this.emitChange('update', model.id);
    return model;
  }

  /**
   * Insert or replace, depending on whether the id is already present.
   * @param {TModel} model
   * @returns {TModel}
   */
  save(model) {
    return this.find(model.id) ? this.update(model) : this.add(model);
  }

  /**
   * @param {string} id
   * @returns {boolean} whether anything was actually removed
   */
  remove(id) {
    const items = this.all();
    const next = items.filter((item) => item.id !== id);
    if (next.length === items.length) return false;
    this.#persist(next);
    this.emitChange('remove', id);
    return true;
  }

  /**
   * Overwrite the whole collection in one write — used by bulk operations such
   * as waitlist promotion, where several records change together and only one
   * change event should fire.
   * @param {TModel[]} models
   */
  replaceAll(models) {
    this.#persist(models);
    this.emitChange('replace', null);
  }

  /** Delete the key entirely. */
  clear() {
    store.remove(this.key);
    this.emitChange('clear', null);
  }

  /**
   * @param {'add'|'update'|'remove'|'replace'|'clear'} action
   * @param {string|null} id
   */
  emitChange(action, id) {
    bus.emit(this.topic, { action, id, key: this.key });
  }

  /** @param {TModel[]} models */
  #persist(models) {
    store.set(
      this.key,
      models.map((model) => model.toJSON())
    );
  }
}
