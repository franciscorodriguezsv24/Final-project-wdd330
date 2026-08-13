/**
 * @file AssignmentBoard — the "who brings what" board.
 *
 * Two columns, unclaimed and claimed, with the coverage ring above them. The
 * board is rendered from state on every change event rather than patched, and
 * uses a single delegated listener for every claim and release button.
 */

import { el, icon, delegate, render } from '../utils/dom.js';
import { t } from '../utils/i18n.js';
import { announce } from '../utils/a11y.js';
import { ProgressRing } from './ProgressRing.js';
import { promptModal, confirmModal } from './Modal.js';
import { toast } from './Toast.js';

export class AssignmentBoard {
  /**
   * @param {object} config
   * @param {HTMLElement} config.mount
   * @param {import('../repositories/AssignmentRepository.js').default} config.repository
   * @param {boolean} [config.readOnly]
   */
  constructor(config) {
    this.mount = config.mount;
    this.repository = config.repository;
    this.readOnly = config.readOnly ?? false;

    this.ring = new ProgressRing({ caption: t('board.covered') });
    this.unclaimedList = el('ul', { class: 'board__list' });
    this.claimedList = el('ul', { class: 'board__list' });
    this.unclaimedCount = el('span', { class: 'board__count' });
    this.claimedCount = el('span', { class: 'board__count' });

    this.#buildShell();
    this.#bindEvents();
    this.render();
  }

  #buildShell() {
    const board = el('div', { class: 'board' }, [
      el('section', { class: 'board__column' }, [
        el('h3', {}, [t('board.unclaimed'), this.unclaimedCount]),
        this.unclaimedList,
      ]),
      el('section', { class: 'board__column' }, [
        el('h3', {}, [t('board.claimed'), this.claimedCount]),
        this.claimedList,
      ]),
    ]);

    render(this.mount, [
      el('div', { class: 'split', style: { marginBlockEnd: 'var(--space-6)' } }, [
        this.ring.element,
        el('div', { class: 'stack', style: { flex: '1', minWidth: '12rem' } }, [
          el('p', { class: 'eyebrow', text: t('board.title') }),
          el('p', { class: 'muted', text: t('board.help') }),
        ]),
      ]),
      board,
    ]);
  }

  #bindEvents() {
    // One listener on the mount handles every row, now and after any re-render.
    this.releaseClaim = delegate(this.mount, 'click', '[data-action="claim"]', (_event, target) => {
      this.#handleClaim(target.dataset.assignmentId);
    });

    this.releaseRelease = delegate(
      this.mount,
      'click',
      '[data-action="release"]',
      (_event, target) => {
        this.#handleRelease(target.dataset.assignmentId, Number(target.dataset.claimIndex));
      }
    );
  }

  render() {
    const { unclaimed, claimed } = this.repository.partitioned();
    const coverage = this.repository.coverage();

    this.ring.update({
      ratio: coverage.ratio,
      caption: t('board.covered'),
      label: t('board.coverageLabel', { claimed: coverage.claimed, needed: coverage.needed }),
    });
    this.ring.reveal();

    this.unclaimedCount.textContent = String(unclaimed.length);
    this.claimedCount.textContent = String(claimed.length);

    render(
      this.unclaimedList,
      unclaimed.length
        ? unclaimed.map((assignment) => this.#row(assignment))
        : el('li', { class: 'muted', text: t('board.allCovered') })
    );

    render(
      this.claimedList,
      claimed.length
        ? claimed.map((assignment) => this.#row(assignment))
        : el('li', { class: 'muted', text: t('board.nothingClaimed') })
    );
  }

  /**
   * @param {import('../models/Assignment.js').Assignment} assignment
   * @returns {HTMLElement}
   */
  #row(assignment) {
    const subtitle = assignment.isCovered
      ? assignment.claimSummary
      : assignment.isPartial
        ? t('board.partial', {
            remaining: assignment.qtyRemaining,
            claimed: assignment.claimSummary,
          })
        : t('board.needed', { count: assignment.qtyNeeded });

    const action = this.readOnly
      ? null
      : assignment.isCovered
        ? el('button', {
            class: 'btn btn--ghost btn--sm',
            type: 'button',
            text: t('action.release'),
            dataset: { action: 'release', assignmentId: assignment.id, claimIndex: '0' },
            'aria-label': t('board.releaseLabel', { label: assignment.label }),
          })
        : el('button', {
            class: 'btn btn--secondary btn--sm',
            type: 'button',
            text: t('action.claim'),
            dataset: { action: 'claim', assignmentId: assignment.id },
            'aria-label': t('board.claimLabel', { label: assignment.label }),
          });

    return el('li', { class: 'assignment', dataset: { covered: String(assignment.isCovered) } }, [
      icon(assignment.isCovered ? 'check' : 'circle'),
      el('div', { class: 'assignment__text' }, [
        el('p', { class: 'assignment__label', text: assignment.label }),
        el('p', { class: 'assignment__sub', text: subtitle }),
      ]),
      action,
    ]);
  }

  /** @param {string} assignmentId */
  async #handleClaim(assignmentId) {
    const assignment = this.repository.find(assignmentId);
    if (!assignment) return;

    const name = await promptModal({
      title: t('board.claimTitle', { label: assignment.label }),
      label: t('board.yourName'),
      help: t('board.claimHelp', { remaining: assignment.qtyRemaining }),
    });
    if (!name) return;

    let qty = 1;
    if (assignment.qtyRemaining > 1) {
      const answer = await promptModal({
        title: t('board.howMany'),
        label: t('board.quantity'),
        type: 'number',
        value: String(assignment.qtyRemaining),
        min: 1,
        max: assignment.qtyRemaining,
      });
      if (answer === null) return;
      qty = Math.max(1, Math.min(Number(answer) || 1, assignment.qtyRemaining));
    }

    this.repository.claim(assignmentId, name, qty);
    toast(t('board.claimedToast', { label: assignment.label }), { variant: 'success' });
    announce(t('board.claimedAnnounce', { name, label: assignment.label }));
  }

  /**
   * @param {string} assignmentId
   * @param {number} claimIndex
   */
  async #handleRelease(assignmentId, claimIndex) {
    const assignment = this.repository.find(assignmentId);
    if (!assignment) return;

    const confirmed = await confirmModal({
      title: t('board.releaseTitle'),
      message: t('board.releaseMessage', { label: assignment.label }),
      confirmLabel: t('action.release'),
      destructive: true,
    });
    if (!confirmed) return;

    this.repository.release(assignmentId, Number.isFinite(claimIndex) ? claimIndex : 0);
    announce(t('board.released', { label: assignment.label }));
  }

  /** Remove the delegated listeners. */
  destroy() {
    this.releaseClaim?.();
    this.releaseRelease?.();
  }
}
