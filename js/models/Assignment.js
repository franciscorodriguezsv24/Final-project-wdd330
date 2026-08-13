/**
 * @file Assignment — one line on the "who brings what" board.
 *
 * The coverage maths lives here because it is asked for in three places: the
 * board itself, the progress ring above it, and the post-event report.
 */

import { uid } from '../utils/id.js';

export class Assignment {
  /** @param {object} [data] */
  constructor(data = {}) {
    this.id = data.id ?? uid('asg');
    this.label = (data.label ?? '').trim();
    this.category = data.category ?? 'item';
    this.qtyNeeded = Math.max(1, Number(data.qtyNeeded) || 1);
    /** @type {{ name: string, qty: number, claimedAt: string }[]} */
    this.claimedBy = Array.isArray(data.claimedBy) ? data.claimedBy : [];
    this.createdAt = data.createdAt ?? new Date().toISOString();
  }

  /* ---- Derived state ---------------------------------------------------- */

  /** @returns {number} */
  get qtyClaimed() {
    return this.claimedBy.reduce((total, claim) => total + (Number(claim.qty) || 0), 0);
  }

  /** @returns {number} how many are still needed */
  get qtyRemaining() {
    return Math.max(this.qtyNeeded - this.qtyClaimed, 0);
  }

  /** @returns {boolean} */
  get isCovered() {
    return this.qtyClaimed >= this.qtyNeeded;
  }

  /** @returns {boolean} someone has helped, but it is not done yet */
  get isPartial() {
    return this.qtyClaimed > 0 && !this.isCovered;
  }

  /** @returns {number} 0–1 */
  get coverage() {
    return Math.min(this.qtyClaimed / this.qtyNeeded, 1);
  }

  /** @returns {string} e.g. "Ana (2), Luis (1)" */
  get claimSummary() {
    return this.claimedBy.map((claim) => `${claim.name} (${claim.qty})`).join(', ');
  }

  /* ---- Transitions ------------------------------------------------------ */

  /**
   * Claim some or all of this item.
   *
   * A claim is capped at what is actually still needed, so two people racing
   * on the same item cannot produce "8 of 6 covered".
   *
   * @param {string} name
   * @param {number} [qty]
   * @returns {Assignment}
   */
  claim(name, qty = 1) {
    const trimmed = String(name ?? '').trim();
    if (!trimmed) throw new Error('A claim needs a name.');

    const amount = Math.min(Math.max(1, Number(qty) || 1), this.qtyRemaining || 1);
    if (this.isCovered) return this;

    return new Assignment({
      ...this.toJSON(),
      claimedBy: [
        ...this.claimedBy,
        { name: trimmed, qty: amount, claimedAt: new Date().toISOString() },
      ],
    });
  }

  /**
   * Release a claim by its index on the list.
   * @param {number} index
   * @returns {Assignment}
   */
  release(index) {
    if (index < 0 || index >= this.claimedBy.length) return this;
    const claimedBy = this.claimedBy.filter((_, i) => i !== index);
    return new Assignment({ ...this.toJSON(), claimedBy });
  }

  /**
   * Release every claim made under a given name.
   * @param {string} name
   * @returns {Assignment}
   */
  releaseByName(name) {
    const target = String(name ?? '')
      .trim()
      .toLowerCase();
    const claimedBy = this.claimedBy.filter((claim) => claim.name.toLowerCase() !== target);
    return new Assignment({ ...this.toJSON(), claimedBy });
  }

  /* ---- Serialization ---------------------------------------------------- */

  /** @returns {object} */
  toJSON() {
    return {
      id: this.id,
      label: this.label,
      category: this.category,
      qtyNeeded: this.qtyNeeded,
      // qtyClaimed is derived, never stored — storing it invites the two
      // numbers to drift apart.
      claimedBy: this.claimedBy.map((claim) => ({ ...claim })),
      createdAt: this.createdAt,
    };
  }

  /** @param {object} raw @returns {Assignment} */
  static fromJSON(raw) {
    return new Assignment(raw);
  }

  /* ---- Collection helpers ----------------------------------------------- */

  /**
   * Overall readiness across the board, weighted by quantity rather than by
   * line count: covering six sodas matters more than covering one napkin.
   *
   * @param {Assignment[]} assignments
   * @returns {{ needed: number, claimed: number, ratio: number, coveredLines: number, totalLines: number }}
   */
  static coverageSummary(assignments) {
    const needed = assignments.reduce((total, a) => total + a.qtyNeeded, 0);
    const claimed = assignments.reduce(
      (total, a) => total + Math.min(a.qtyClaimed, a.qtyNeeded),
      0
    );
    return {
      needed,
      claimed,
      ratio: needed === 0 ? 0 : claimed / needed,
      coveredLines: assignments.filter((a) => a.isCovered).length,
      totalLines: assignments.length,
    };
  }

  /**
   * @param {Assignment[]} assignments
   * @returns {{ unclaimed: Assignment[], claimed: Assignment[] }}
   */
  static partition(assignments) {
    return {
      unclaimed: assignments.filter((a) => !a.isCovered),
      claimed: assignments.filter((a) => a.isCovered),
    };
  }
}
