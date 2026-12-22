// -----------------------------------------------------------------------------
// The "Glycémie" device and the logic that turns readings into Gladys states
// and scene events. Both sources (Gladys Plus webhook and local web service)
// feed the same tracker, which drops the readings it has already seen.
// -----------------------------------------------------------------------------

import { readFile, writeFile } from 'node:fs/promises';
import {
  createLogger,
  DEVICE_FEATURE_CATEGORIES,
  DEVICE_FEATURE_TYPES,
  DEVICE_POLL_FREQUENCIES,
} from '@gladysassistant/integration-sdk';
import { LEVELS, levelOf, trendIndex, trendText } from './glucose.js';

const logger = createLogger({ name: 'glucose' });

const DEVICE_TYPE = 'glucose';
// One user, one CGM stream: a fixed platform id keeps the external ids stable.
const PLATFORM_ID = 'glucodatahandler';

// Feature keys are stored by Gladys forever: never rename them.
export const FEATURE = {
  GLUCOSE: 'glucose',
  DELTA: 'delta',
  TREND: 'trend',
  TREND_INDEX: 'trend-index',
  LEVEL: 'level',
  DATA_LOST: 'data-lost',
};

export const SCENE_TRIGGER = 'glucose_level_changed';
export const NO_DATA = 'no_data';
// Stored in the users' dashboards: never rename it.
export const WIDGET_KEY = 'glucose';

// A delta only makes sense against a close previous value.
const MAX_DELTA_GAP_MS = 15 * 60 * 1000;

const unknownSensor = (name, key, ids, min, max, extra = {}) => ({
  name,
  external_id: ids.feature(key),
  category: DEVICE_FEATURE_CATEGORIES.UNKNOWN,
  type: DEVICE_FEATURE_TYPES.UNKNOWN.UNKNOWN,
  min,
  max,
  read_only: true,
  has_feedback: false,
  keep_history: true,
  ...extra,
});

export function deviceIds(gladys) {
  return gladys.externalIds(DEVICE_TYPE, PLATFORM_ID);
}

/** Discovery payload of the single device. */
export function buildDevice(gladys) {
  const ids = deviceIds(gladys);
  return {
    name: 'Glycémie',
    external_id: ids.device,
    // Polled every minute to read the local web service and to detect lost
    // data, whatever the source.
    should_poll: true,
    poll_frequency: DEVICE_POLL_FREQUENCIES.EVERY_MINUTES,
    features: [
      unknownSensor('Glycémie (mg/dL)', FEATURE.GLUCOSE, ids, 20, 600),
      unknownSensor('Variation (mg/dL en 5 min)', FEATURE.DELTA, ids, -100, 100),
      {
        name: 'Tendance',
        external_id: ids.feature(FEATURE.TREND),
        category: DEVICE_FEATURE_CATEGORIES.TEXT,
        type: DEVICE_FEATURE_TYPES.TEXT.TEXT,
        min: 0,
        max: 0,
        read_only: true,
        has_feedback: false,
        keep_history: false,
      },
      unknownSensor(
        'Tendance (-3 chute rapide, +3 hausse rapide)',
        FEATURE.TREND_INDEX,
        ids,
        -3,
        3,
      ),
      unknownSensor('Niveau (-2 très bas, 0 normal, +2 très haut)', FEATURE.LEVEL, ids, -2, 2),
      unknownSensor('Données perdues (1 = oui)', FEATURE.DATA_LOST, ids, 0, 1),
    ],
  };
}

// Direction from a 5-minute delta, Nightscout thresholds (1/2/3 mg/dL/min).
function directionFromDelta(delta) {
  if (delta === null) return null;
  const perMinute = delta / 5;
  if (perMinute <= -3) return 'DoubleDown';
  if (perMinute <= -2) return 'SingleDown';
  if (perMinute <= -1) return 'FortyFiveDown';
  if (perMinute < 1) return 'Flat';
  if (perMinute < 2) return 'FortyFiveUp';
  if (perMinute < 3) return 'SingleUp';
  return 'DoubleUp';
}

/** Small JSON file store under /data, so a restart does not re-fire events. */
export function fileStorage(path) {
  return {
    async load() {
      try {
        return JSON.parse(await readFile(path, 'utf8'));
      } catch {
        return null;
      }
    },
    async save(state) {
      try {
        await writeFile(path, JSON.stringify(state));
      } catch (err) {
        logger.warn(`Cannot save state: ${err.message}`);
      }
    },
  };
}

export function memoryStorage(initial = null) {
  let state = initial;
  return {
    async load() {
      return state;
    },
    async save(next) {
      state = next;
    },
  };
}

export class GlucoseTracker {
  constructor(gladys, storage, now = () => Date.now()) {
    this.gladys = gladys;
    this.storage = storage;
    this.now = now;
    // { date, sgv, level } of the last published reading, `lost` flag.
    this.state = null;
    this.loaded = false;
  }

  async load() {
    if (!this.loaded) {
      this.state = await this.storage.load();
      this.loaded = true;
    }
    return this.state;
  }

  get lastReading() {
    return this.state;
  }

  /**
   * Publish the readings not seen yet. Returns the number of new readings.
   * @param {ReturnType<import('./glucose.js').parseEntries>} readings
   */
  async ingest(readings, config, source) {
    await this.load();
    const lastDate = this.state?.date ?? 0;
    const fresh = readings.filter((r) => r.date > lastDate && r.date <= this.now() + 60_000);
    if (fresh.length === 0) return 0;

    const ids = deviceIds(this.gladys);
    const latest = fresh[fresh.length - 1];
    const previous = fresh.length > 1 ? fresh[fresh.length - 2] : this.state;

    let delta = latest.delta;
    if (delta === null && previous && latest.date - previous.date <= MAX_DELTA_GAP_MS) {
      delta = latest.sgv - previous.sgv;
    }
    const direction = latest.direction ?? directionFromDelta(delta);
    const level = levelOf(latest.sgv, config);

    // Older readings of a batch (a catch-up upload) go to the history only.
    const states = fresh.slice(0, -1).map((r) => ({
      device_feature_external_id: ids.feature(FEATURE.GLUCOSE),
      state: r.sgv,
      created_at: new Date(r.date).toISOString(),
    }));
    states.push(
      { device_feature_external_id: ids.feature(FEATURE.GLUCOSE), state: latest.sgv },
      {
        device_feature_external_id: ids.feature(FEATURE.TREND_INDEX),
        state: trendIndex(direction),
      },
      { device_feature_external_id: ids.feature(FEATURE.LEVEL), state: LEVELS[level] },
      { device_feature_external_id: ids.feature(FEATURE.DATA_LOST), state: 0 },
    );
    if (delta !== null) {
      states.push({
        device_feature_external_id: ids.feature(FEATURE.DELTA),
        state: Math.round(delta * 10) / 10,
      });
    }
    // publishStates takes at most 100 states per request.
    for (let i = 0; i < states.length; i += 100) {
      await this.gladys.publishStates(states.slice(i, i + 100));
    }
    await this.gladys.publishState(ids.feature(FEATURE.TREND), { text: trendText(direction) });

    const previousLevel = this.state ? (this.state.lost ? NO_DATA : this.state.level) : null;
    this.state = { date: latest.date, sgv: latest.sgv, delta, direction, level, lost: false };
    await this.storage.save(this.state);
    this.refreshWidget();
    logger.info(`${source}: ${latest.sgv} mg/dL (${level}, ${direction ?? 'no trend'})`);

    if (previousLevel !== level) {
      await this.fireLevelChanged(level, previousLevel, latest.sgv, direction);
    }
    return fresh.length;
  }

  /**
   * Publish the last known values again, without scene events. Gladys drops
   * the states of a device that is not created yet: called when the user
   * adds the device, and on every (re)connection.
   */
  async republish() {
    await this.load();
    if (!this.state) return false;
    const ids = deviceIds(this.gladys);
    const { sgv, delta = null, direction = null, level, lost } = this.state;
    const states = [
      { device_feature_external_id: ids.feature(FEATURE.GLUCOSE), state: sgv },
      {
        device_feature_external_id: ids.feature(FEATURE.TREND_INDEX),
        state: trendIndex(direction),
      },
      { device_feature_external_id: ids.feature(FEATURE.LEVEL), state: LEVELS[level] ?? 0 },
      { device_feature_external_id: ids.feature(FEATURE.DATA_LOST), state: lost ? 1 : 0 },
    ];
    if (delta !== null) {
      states.push({
        device_feature_external_id: ids.feature(FEATURE.DELTA),
        state: Math.round(delta * 10) / 10,
      });
    }
    await this.gladys.publishStates(states);
    await this.gladys.publishState(ids.feature(FEATURE.TREND), { text: trendText(direction) });
    return true;
  }

  /** Flag the data as lost once no value came for `stale_minutes`. */
  async checkStale(config) {
    await this.load();
    if (!this.state || this.state.lost) return false;
    if (this.now() - this.state.date < config.stale_minutes * 60 * 1000) return false;
    const ids = deviceIds(this.gladys);
    await this.gladys.publishState(ids.feature(FEATURE.DATA_LOST), 1);
    const previousLevel = this.state.level;
    this.state = { ...this.state, lost: true };
    await this.storage.save(this.state);
    this.refreshWidget();
    logger.warn(`No glucose value for ${config.stale_minutes} minutes`);
    await this.fireLevelChanged(NO_DATA, previousLevel, null, null);
    return true;
  }

  /** Ask the dashboards to reload the widget, best effort. */
  refreshWidget() {
    try {
      this.gladys.requestWidgetRefresh(WIDGET_KEY);
    } catch (err) {
      logger.debug(`Widget refresh skipped: ${err.message}`);
    }
  }

  async fireLevelChanged(level, previousLevel, sgv, direction) {
    try {
      await this.gladys.publishSceneEvent(SCENE_TRIGGER, {
        level,
        previous_level: previousLevel,
        glucose: sgv,
        trend: direction ? trendText(direction) : null,
      });
    } catch (err) {
      logger.error(`Scene event failed: ${err.message}`);
    }
  }
}
