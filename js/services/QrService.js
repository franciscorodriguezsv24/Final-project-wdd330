/**
 * @file QrService — QR Server (goqr.me) code generation.
 *
 * API #4. Keyless and unlimited. Chosen over a JavaScript QR library because
 * this project may not use JS libraries at all — an API call is the honest way
 * to get the same feature, and it keeps the bundle at zero dependencies.
 *
 * The endpoint returns an image rather than JSON, so this service builds URLs
 * instead of fetching. That has a useful side effect at a venue with no
 * signal: once the browser has the image in its HTTP cache, the check-in
 * screen keeps rendering it offline.
 *
 * @see https://goqr.me/api/doc/create-qr-code/
 */

import { API } from '../config/constants.js';
import { ApiClient } from '../core/ApiClient.js';

export class QrService {
  /**
   * A QR code image URL for arbitrary text.
   *
   * @param {string} data usually the event's share URL
   * @param {object} [options]
   * @param {number} [options.size] pixels, square
   * @param {string} [options.dark] foreground colour, without the leading #
   * @param {string} [options.light] background colour, without the leading #
   * @param {number} [options.margin] quiet-zone modules
   * @param {'L'|'M'|'Q'|'H'} [options.ecc] error correction level
   * @returns {string}
   */
  static codeUrl(data, options = {}) {
    const {
      size = 512,
      dark = '0F1B33',
      light = 'FFFFFF',
      margin = 2,
      // "M" survives a phone screen at an awkward angle without inflating the
      // module count the way "H" does, which matters when it is printed small.
      ecc = 'M',
    } = options;

    return ApiClient.buildUrl(API.qr, {
      data,
      size: `${size}x${size}`,
      color: dark,
      bgcolor: light,
      margin,
      ecc,
      format: 'png',
    });
  }

  /**
   * The code for one event, sized for display on a phone or for printing.
   * @param {string} shareUrl
   * @param {'screen'|'print'} [target]
   * @returns {string}
   */
  static forEvent(shareUrl, target = 'screen') {
    return QrService.codeUrl(shareUrl, {
      size: target === 'print' ? 1024 : 512,
      // Print gets pure black for the sharpest possible edge on paper.
      dark: target === 'print' ? '000000' : '0F1B33',
      margin: target === 'print' ? 4 : 2,
    });
  }

  /**
   * Warm the browser's HTTP cache before the coordinator reaches the venue,
   * so the check-in screen works when the signal does not.
   * @param {string} url
   * @returns {Promise<boolean>} whether the image loaded
   */
  static preload(url) {
    return new Promise((resolve) => {
      const image = new Image();
      image.onload = () => resolve(true);
      image.onerror = () => resolve(false);
      image.src = url;
    });
  }
}
