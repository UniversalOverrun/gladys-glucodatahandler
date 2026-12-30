// -----------------------------------------------------------------------------
// The Local / Cloud / Unreachable badge Gladys shows on the device card, with
// its "degraded" flag: which road the glucose takes right now.
// -----------------------------------------------------------------------------

import { createLogger, DEVICE_TRANSPORTS } from '@gladysassistant/integration-sdk';
import { localBaseUrl } from './config.js';
import { deviceIds } from './sensor.js';

const logger = createLogger({ name: 'transport' });

// The phone is read every minute: a few missed reads (Wi-Fi asleep) must not
// make the badge blink.
const PHONE_GRACE_MS = 5 * 60 * 1000;

const REFUSED_MESSAGE = {
  en: 'The phone answers over Wi-Fi but refuses to give the glucose. Check the API secret, then use the local mode test button.',
  fr: 'Le téléphone répond en Wi-Fi mais refuse de donner la glycémie. Vérifiez le secret API, puis utilisez le bouton de test du mode local.',
};
const NO_VALUE_MESSAGE = {
  en: 'The phone answers over Wi-Fi but has no recent glucose value. Check GlucoDataHandler and the sensor app.',
  fr: "Le téléphone répond en Wi-Fi mais n'a pas de glycémie récente. Vérifiez GlucoDataHandler et l'application du capteur.",
};

const degraded = (transport, message) => ({ transport, degraded: true, message });

export class TransportReporter {
  /** @param {import('./sensor.js').GlucoseTracker} tracker */
  constructor(gladys, tracker) {
    this.gladys = gladys;
    this.tracker = tracker;
    // Last answer of the phone over Wi-Fi: { at, refused }.
    this.phone = null;
    // Date of the newest reading received through Gladys Plus.
    this.uploadDate = null;
    this.published = null;
  }

  phoneAnswered({ refused = false } = {}) {
    this.phone = { at: this.tracker.now(), refused };
  }

  forgetPhone() {
    this.phone = null;
  }

  uploadReceived(readings) {
    // Same tolerance as the tracker: a date in the future is not a reading.
    const limit = this.tracker.now() + 60_000;
    const dates = readings.map((r) => r.date).filter((date) => date <= limit);
    if (dates.length > 0) this.uploadDate = Math.max(this.uploadDate ?? 0, ...dates);
  }

  /**
   * The current badge, or null when nothing tells yet (just after a restart,
   * or while waiting for the next value): Gladys then keeps the previous one.
   */
  async current(config) {
    const state = await this.tracker.load();
    const now = this.tracker.now();
    const isRecent = (date) => Boolean(date) && now - date < config.stale_minutes * 60 * 1000;

    const viaCloud = isRecent(this.uploadDate);
    const viaWifi =
      Boolean(localBaseUrl(config)) && this.phone !== null && now - this.phone.at < PHONE_GRACE_MS;

    if (viaWifi && this.phone.refused) {
      return degraded(
        viaCloud ? DEVICE_TRANSPORTS.CLOUD : DEVICE_TRANSPORTS.LOCAL,
        REFUSED_MESSAGE,
      );
    }
    if (viaWifi) {
      return isRecent(state?.date)
        ? { transport: DEVICE_TRANSPORTS.LOCAL }
        : degraded(DEVICE_TRANSPORTS.LOCAL, NO_VALUE_MESSAGE);
    }
    // Not degraded, even with a phone address set: being away from home is
    // the normal use of Gladys Plus, not a fault.
    if (viaCloud) return { transport: DEVICE_TRANSPORTS.CLOUD };
    return isRecent(state?.date) ? null : { transport: DEVICE_TRANSPORTS.UNREACHABLE };
  }

  /**
   * Send the badge to Gladys when it changed. `force` sends it anyway: Gladys
   * ignores the badge of a device the user has not added yet.
   */
  async publish(config, { force = false } = {}) {
    const badge = await this.current(config);
    if (!badge) return;
    const key = JSON.stringify(badge);
    if (!force && key === this.published) return;
    this.published = key;
    try {
      await this.gladys.publishTransports([
        { external_id: deviceIds(this.gladys).device, ...badge },
      ]);
    } catch (err) {
      // Cosmetic: never let it break the glucose. Retried at the next poll.
      this.published = null;
      logger.debug(`Transport badge skipped: ${err.message}`);
    }
  }
}
