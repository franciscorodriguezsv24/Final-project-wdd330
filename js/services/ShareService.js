/**
 * @file ShareService — the three ways an event leaves this device.
 *
 * There is no server and no account, so a share link has to carry the event
 * itself. The event is compacted, JSON-encoded, UTF-8 encoded, then Base64URL
 * encoded into a query parameter. The recipient's browser decodes it back into
 * a model without either device ever talking to the other.
 *
 * Base64URL rather than plain Base64 because `+`, `/` and `=` all misbehave in
 * a URL that gets pasted into a chat client and auto-linkified.
 */

import { SHARE_PARAM } from '../config/constants.js';
import { EventModel } from '../models/EventModel.js';
import { PlacesService } from './PlacesService.js';
import { formatDateTime } from '../utils/dateUtils.js';

export class ShareService {
  /* ---- Encoding --------------------------------------------------------- */

  /**
   * Compact event → Base64URL string.
   *
   * `encodeURIComponent` + `unescape` is the standard way to get btoa (which
   * is Latin-1 only) to accept a UTF-8 string, which matters the moment a
   * title contains "Día" or "Cuscatlán".
   *
   * @param {EventModel} event
   * @returns {string}
   */
  static encode(event) {
    const json = JSON.stringify(event.toShareJSON());
    const utf8 = new TextEncoder().encode(json);
    let binary = '';
    utf8.forEach((byte) => {
      binary += String.fromCharCode(byte);
    });
    return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  }

  /**
   * Base64URL string → EventModel, or null when it cannot be read.
   *
   * A corrupt payload is a normal case, not an exception: chat clients truncate
   * long links, and people edit URLs by hand.
   *
   * @param {string} encoded
   * @returns {EventModel|null}
   */
  static decode(encoded) {
    try {
      const base64 = encoded.replace(/-/g, '+').replace(/_/g, '/');
      const padded = base64.padEnd(Math.ceil(base64.length / 4) * 4, '=');
      const binary = atob(padded);
      const bytes = Uint8Array.from(binary, (char) => char.charCodeAt(0));
      const json = new TextDecoder().decode(bytes);
      const compact = JSON.parse(json);
      if (!compact || typeof compact !== 'object' || !compact.t) return null;
      return EventModel.fromShareJSON(compact);
    } catch (error) {
      console.warn('ShareService: could not decode the share payload.', error);
      return null;
    }
  }

  /**
   * The full share URL for an event.
   * @param {EventModel} event
   * @returns {string}
   */
  static urlFor(event) {
    const url = new URL('event.html', window.location.href);
    url.searchParams.set(SHARE_PARAM, ShareService.encode(event));
    return url.toString();
  }

  /**
   * Read an event out of the current page's query string, if one is there.
   * @returns {EventModel|null}
   */
  static fromCurrentUrl() {
    const encoded = new URLSearchParams(window.location.search).get(SHARE_PARAM);
    return encoded ? ShareService.decode(encoded) : null;
  }

  /* ---- Delivery --------------------------------------------------------- */

  /**
   * Copy text to the clipboard, with a fallback for non-secure contexts where
   * the async Clipboard API is unavailable.
   * @param {string} text
   * @returns {Promise<boolean>}
   */
  static async copy(text) {
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(text);
        return true;
      }
    } catch {
      /* fall through to the legacy path */
    }

    try {
      const textarea = document.createElement('textarea');
      textarea.value = text;
      textarea.setAttribute('readonly', '');
      textarea.style.position = 'fixed';
      textarea.style.opacity = '0';
      document.body.append(textarea);
      textarea.select();
      const ok = document.execCommand('copy');
      textarea.remove();
      return ok;
    } catch {
      return false;
    }
  }

  /** @returns {boolean} */
  static get canUseNativeShare() {
    return typeof navigator.share === 'function';
  }

  /**
   * Offer the native share sheet.
   * @param {{ title: string, text: string, url: string }} payload
   * @returns {Promise<'shared'|'cancelled'|'unsupported'>}
   */
  static async nativeShare(payload) {
    if (!ShareService.canUseNativeShare) return 'unsupported';
    try {
      await navigator.share(payload);
      return 'shared';
    } catch (error) {
      // Dismissing the sheet rejects with AbortError; that is not a failure.
      if (error?.name === 'AbortError') return 'cancelled';
      console.warn('ShareService: native share failed.', error);
      return 'unsupported';
    }
  }

  /**
   * A plain-text summary sized and shaped for pasting into a group chat.
   *
   * Deliberately not Markdown: WhatsApp renders its own subset and mangles the
   * rest, so this uses only line breaks, emoji and plain punctuation.
   *
   * @param {EventModel} event
   * @param {object} [context]
   * @param {import('../models/Assignment.js').Assignment[]} [context.assignments]
   * @param {number} [context.goingCount]
   * @param {string} [context.lang]
   * @returns {string}
   */
  static toPlainText(event, context = {}) {
    const lang = context.lang ?? 'en';
    const lines = [];

    lines.push(`📅 ${event.title}`);
    lines.push('');
    lines.push(`🕐 ${formatDateTime(event.startISO, lang)}`);

    if (event.location.name) {
      lines.push(`📍 ${event.location.name}`);
      if (event.location.address && event.location.address !== event.location.name) {
        lines.push(`   ${event.location.address}`);
      }
    }

    if (event.hasCoordinates) {
      lines.push(`🗺️ ${PlacesService.directionsUrl(event.location)}`);
    }

    if (event.description) {
      lines.push('');
      lines.push(event.description);
    }

    if (event.hasCapacityLimit) {
      lines.push('');
      lines.push(`👥 ${context.goingCount ?? 0} / ${event.capacity}`);
    }

    const open = (context.assignments ?? []).filter((assignment) => !assignment.isCovered);
    if (open.length > 0) {
      lines.push('');
      lines.push('🙋 Still needed:');
      open.forEach((assignment) => {
        lines.push(`  • ${assignment.label} — ${assignment.qtyRemaining} left`);
      });
    }

    lines.push('');
    lines.push('👉 RSVP and claim an item:');
    lines.push(ShareService.urlFor(event));

    return lines.join('\n');
  }

  /**
   * A wa.me deep link that opens WhatsApp with the summary pre-filled.
   * @param {EventModel} event
   * @param {object} [context]
   * @returns {string}
   */
  static whatsappUrl(event, context = {}) {
    return `https://wa.me/?text=${encodeURIComponent(ShareService.toPlainText(event, context))}`;
  }
}
