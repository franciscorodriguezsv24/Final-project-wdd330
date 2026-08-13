/**
 * @file IcsService — a hand-built RFC 5545 calendar file.
 *
 * Written against the spec rather than pulled from a library, which is the
 * point of the exercise. The three rules that actually break calendar imports
 * if you get them wrong, and which are all handled below:
 *
 *   1. Lines end with CRLF, not LF.
 *   2. Lines are folded at 75 octets, with a leading space on continuations.
 *   3. Commas, semicolons, backslashes and newlines inside a value must be
 *      escaped, or a venue called "Parque, Zona 1" silently truncates.
 *
 * @see https://datatracker.ietf.org/doc/html/rfc5545
 */

import { toIcsStamp } from '../utils/dateUtils.js';

const CRLF = '\r\n';

export class IcsService {
  /**
   * Build the .ics text for one event.
   *
   * @param {import('../models/EventModel.js').EventModel} event
   * @param {{ shareUrl?: string, organizer?: string }} [options]
   * @returns {string}
   */
  static build(event, options = {}) {
    const start = toIcsStamp(event.startISO);
    // A calendar entry with no end is rendered inconsistently across clients,
    // so an event without one is given a sensible two-hour default.
    const end = event.endISO
      ? toIcsStamp(event.endISO)
      : toIcsStamp(new Date(new Date(event.startISO).getTime() + 2 * 3_600_000).toISOString());

    const location = [event.location.name, event.location.address].filter(Boolean).join(', ');

    const description = [
      event.description,
      options.shareUrl ? `\n${options.shareUrl}` : '',
      event.needs.length
        ? `\n\nNeeded: ${event.needs.map((n) => `${n.label} x${n.qtyNeeded}`).join(', ')}`
        : '',
    ]
      .filter(Boolean)
      .join('');

    const lines = [
      'BEGIN:VCALENDAR',
      'VERSION:2.0',
      'PRODID:-//Gather//WDD330 Final Project//EN',
      'CALSCALE:GREGORIAN',
      'METHOD:PUBLISH',
      'BEGIN:VEVENT',
      `UID:${event.id}@gather-wdd330.netlify.app`,
      `DTSTAMP:${toIcsStamp(new Date().toISOString())}`,
      `DTSTART:${start}`,
      `DTEND:${end}`,
      `SUMMARY:${IcsService.escape(event.title)}`,
      description ? `DESCRIPTION:${IcsService.escape(description)}` : null,
      location ? `LOCATION:${IcsService.escape(location)}` : null,
      options.shareUrl ? `URL:${IcsService.escape(options.shareUrl)}` : null,
      event.hasCoordinates ? `GEO:${event.location.lat};${event.location.lng}` : null,
      `STATUS:${event.isCancelled ? 'CANCELLED' : 'CONFIRMED'}`,
      `CATEGORIES:${IcsService.escape(event.type.toUpperCase())}`,
      'TRANSP:OPAQUE',
      // A reminder two hours out is the one people actually want for an
      // activity they have to travel to.
      'BEGIN:VALARM',
      'TRIGGER:-PT2H',
      'ACTION:DISPLAY',
      `DESCRIPTION:${IcsService.escape(event.title)}`,
      'END:VALARM',
      'END:VEVENT',
      'END:VCALENDAR',
    ].filter(Boolean);

    return lines.map(IcsService.fold).join(CRLF) + CRLF;
  }

  /**
   * Escape the four characters RFC 5545 reserves inside a text value.
   * Order matters: the backslash must be escaped first or it would double-
   * escape the replacements that follow.
   * @param {string} value
   * @returns {string}
   */
  static escape(value) {
    return String(value ?? '')
      .replace(/\\/g, '\\\\')
      .replace(/;/g, '\\;')
      .replace(/,/g, '\\,')
      .replace(/\r?\n/g, '\\n');
  }

  /**
   * Fold a content line to 75 octets, continuing with a leading space.
   *
   * The limit is octets, not characters, so an accented Spanish venue name is
   * measured after UTF-8 encoding — otherwise "Cuscatlán" pushes a line over
   * the limit without the count noticing.
   *
   * @param {string} line
   * @returns {string}
   */
  static fold(line) {
    const encoder = new TextEncoder();
    if (encoder.encode(line).length <= 75) return line;

    const parts = [];
    let current = '';
    let currentBytes = 0;
    // The continuation space costs one octet, so subsequent lines get 74.
    let limit = 75;

    for (const char of line) {
      const charBytes = encoder.encode(char).length;
      if (currentBytes + charBytes > limit) {
        parts.push(current);
        current = char;
        currentBytes = charBytes;
        limit = 74;
      } else {
        current += char;
        currentBytes += charBytes;
      }
    }
    parts.push(current);

    return parts.join(`${CRLF} `);
  }

  /**
   * Trigger a download of the .ics file.
   *
   * The object URL is revoked on the next tick rather than immediately —
   * revoking it synchronously cancels the download in some browsers.
   *
   * @param {import('../models/EventModel.js').EventModel} event
   * @param {{ shareUrl?: string }} [options]
   */
  static download(event, options = {}) {
    const blob = new Blob([IcsService.build(event, options)], {
      type: 'text/calendar;charset=utf-8',
    });
    const url = URL.createObjectURL(blob);

    const link = document.createElement('a');
    link.href = url;
    link.download = `${IcsService.slug(event.title) || 'event'}.ics`;
    document.body.append(link);
    link.click();
    link.remove();

    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  /**
   * @param {string} value
   * @returns {string} a filesystem-safe filename stem
   */
  static slug(value) {
    return String(value ?? '')
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 50);
  }
}
