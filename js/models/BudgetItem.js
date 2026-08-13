/**
 * @file BudgetItem — one line of the budget, with estimated vs actual cost.
 */

import { uid } from '../utils/id.js';

export class BudgetItem {
  /** @param {object} [data] */
  constructor(data = {}) {
    this.id = data.id ?? uid('bud');
    this.label = (data.label ?? '').trim();
    this.unitCost = Math.max(0, Number(data.unitCost) || 0);
    this.qty = Math.max(0, Number(data.qty) || 0);
    /** Null until the coordinator reconciles after the event. */
    this.actual = data.actual === null || data.actual === undefined ? null : Number(data.actual);
    this.createdAt = data.createdAt ?? new Date().toISOString();
  }

  /** @returns {number} */
  get estimated() {
    return this.unitCost * this.qty;
  }

  /** @returns {boolean} */
  get isReconciled() {
    return this.actual !== null && Number.isFinite(this.actual);
  }

  /** @returns {number} positive means over budget */
  get variance() {
    return this.isReconciled ? this.actual - this.estimated : 0;
  }

  /** @returns {object} */
  toJSON() {
    return {
      id: this.id,
      label: this.label,
      unitCost: this.unitCost,
      qty: this.qty,
      actual: this.actual,
      createdAt: this.createdAt,
    };
  }

  /** @param {object} raw @returns {BudgetItem} */
  static fromJSON(raw) {
    return new BudgetItem(raw);
  }

  /**
   * Roll up a budget, including the number that decides whether an activity is
   * still affordable: cost per attendee, which moves every time an RSVP does.
   *
   * @param {BudgetItem[]} items
   * @param {number} headcount confirmed attendees, guests included
   * @returns {{ estimated: number, actual: number, variance: number, perPerson: number, reconciled: boolean }}
   */
  static summarize(items, headcount = 0) {
    const estimated = items.reduce((total, item) => total + item.estimated, 0);
    const reconciledItems = items.filter((item) => item.isReconciled);
    const actual = reconciledItems.reduce((total, item) => total + item.actual, 0);
    const allReconciled = items.length > 0 && reconciledItems.length === items.length;
    const basis = allReconciled ? actual : estimated;

    return {
      estimated,
      actual,
      variance: allReconciled ? actual - estimated : 0,
      perPerson: headcount > 0 ? basis / headcount : 0,
      reconciled: allReconciled,
    };
  }
}
