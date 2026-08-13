/**
 * @file BudgetRepository — budget lines for one event.
 */

import { Repository } from '../core/Repository.js';
import { STORAGE_KEYS } from '../config/constants.js';
import { TOPICS } from '../core/EventBus.js';
import { BudgetItem } from '../models/BudgetItem.js';

class BudgetRepository extends Repository {
  /** @param {string} eventId */
  constructor(eventId) {
    super({
      key: STORAGE_KEYS.budget(eventId),
      topic: TOPICS.budgetChanged,
      hydrate: BudgetItem.fromJSON,
    });
    this.eventId = eventId;
  }

  /**
   * @param {number} headcount confirmed attendees, guests included
   * @returns {ReturnType<typeof BudgetItem.summarize>}
   */
  summary(headcount = 0) {
    return BudgetItem.summarize(this.all(), headcount);
  }

  /**
   * Record what a line actually cost, for post-event reconciliation.
   * @param {string} itemId
   * @param {number|null} actual
   * @returns {BudgetItem|null}
   */
  reconcile(itemId, actual) {
    const item = this.find(itemId);
    if (!item) return null;
    return this.update(
      new BudgetItem({
        ...item.toJSON(),
        actual: actual === null || actual === '' ? null : Number(actual),
      })
    );
  }
}

/** @type {Map<string, BudgetRepository>} */
const instances = new Map();

/**
 * @param {string} eventId
 * @returns {BudgetRepository}
 */
export function budgetRepositoryFor(eventId) {
  if (!instances.has(eventId)) instances.set(eventId, new BudgetRepository(eventId));
  return instances.get(eventId);
}
