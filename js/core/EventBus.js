/**
 * @file EventBus — a tiny publish/subscribe channel.
 *
 * This is the reason no view ever imports another view. A repository writes
 * through the Store and publishes a change; whichever components happen to be
 * mounted re-render themselves from state. Data flows in exactly one direction:
 *
 *   view → repository → Store → EventBus → subscribed components
 */

export class EventBus {
  /** @type {Map<string, Set<Function>>} */
  #channels = new Map();

  /**
   * Subscribe to a topic.
   * @param {string} topic
   * @param {(payload: unknown) => void} handler
   * @returns {() => void} an unsubscribe function, so views can clean up in destroy()
   */
  on(topic, handler) {
    if (typeof handler !== 'function') {
      throw new TypeError('EventBus.on expects a function handler');
    }
    if (!this.#channels.has(topic)) this.#channels.set(topic, new Set());
    this.#channels.get(topic).add(handler);
    return () => this.off(topic, handler);
  }

  /**
   * Subscribe for a single delivery, then unsubscribe automatically.
   * @param {string} topic
   * @param {(payload: unknown) => void} handler
   * @returns {() => void}
   */
  once(topic, handler) {
    const wrapped = (payload) => {
      this.off(topic, wrapped);
      handler(payload);
    };
    return this.on(topic, wrapped);
  }

  /**
   * @param {string} topic
   * @param {Function} handler
   */
  off(topic, handler) {
    this.#channels.get(topic)?.delete(handler);
  }

  /**
   * Publish to every subscriber. A throwing handler is logged and skipped so
   * one broken component cannot stop the others from updating.
   * @param {string} topic
   * @param {unknown} [payload]
   */
  emit(topic, payload) {
    const handlers = this.#channels.get(topic);
    if (!handlers) return;
    // Copy first: a handler is allowed to unsubscribe during dispatch.
    for (const handler of [...handlers]) {
      try {
        handler(payload);
      } catch (error) {
        console.error(`EventBus handler for "${topic}" threw:`, error);
      }
    }
  }

  /** Remove every subscriber, or every subscriber on one topic. */
  clear(topic) {
    if (topic) this.#channels.delete(topic);
    else this.#channels.clear();
  }
}

/** The single bus shared by the whole application. */
export const bus = new EventBus();

/** Topic names, kept in one place so a typo is a missing import, not a silent no-op. */
export const TOPICS = {
  eventsChanged: 'events:changed',
  attendeesChanged: 'attendees:changed',
  assignmentsChanged: 'assignments:changed',
  budgetChanged: 'budget:changed',
  settingsChanged: 'settings:changed',
  toast: 'ui:toast',
  storageError: 'storage:error',
};
