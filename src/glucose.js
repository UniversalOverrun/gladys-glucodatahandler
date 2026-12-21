// -----------------------------------------------------------------------------
// Pure glucose helpers: parsing the Nightscout / xDrip+ payloads that
// GlucoDataHandler sends or serves, and classifying a reading.
// No I/O here, so everything is unit-testable.
// -----------------------------------------------------------------------------

import { createHash } from 'node:crypto';

// Nightscout direction -> trend index (-3 falling fast ... +3 rising fast).
export const TREND_INDEX = {
  DoubleDown: -3,
  SingleDown: -2,
  FortyFiveDown: -1,
  Flat: 0,
  FortyFiveUp: 1,
  SingleUp: 2,
  DoubleUp: 3,
};

// Text shown in Gladys for each direction (arrow + French/English words).
const TREND_TEXT = {
  DoubleDown: '⇊ chute rapide',
  SingleDown: '↓ en baisse',
  FortyFiveDown: '↘ baisse lente',
  Flat: '→ stable',
  FortyFiveUp: '↗ hausse lente',
  SingleUp: '↑ en hausse',
  DoubleUp: '⇈ hausse rapide',
};

// Alert levels, ordered so scenes can compare them (< 0 = low side).
export const LEVELS = {
  very_low: -2,
  low: -1,
  normal: 0,
  high: 1,
  very_high: 2,
};

// Readings outside this range are sensor errors, never real values.
const MIN_SGV = 20;
const MAX_SGV = 600;

/** SHA-1 of the API secret, the form GlucoDataHandler expects in `api-secret`. */
export function hashSecret(secret) {
  return createHash('sha1').update(String(secret)).digest('hex');
}

/**
 * Turn a Nightscout entries payload (array, single object or JSON string) into
 * clean readings sorted oldest first. Invalid entries are dropped.
 * @returns {{ sgv: number, date: number, direction: string|null, delta: number|null }[]}
 */
export function parseEntries(payload) {
  let data = payload;
  if (typeof data === 'string') {
    try {
      data = JSON.parse(data);
    } catch {
      return [];
    }
  }
  if (data && !Array.isArray(data) && Array.isArray(data.entries)) {
    data = data.entries;
  }
  const list = Array.isArray(data) ? data : data ? [data] : [];
  const readings = [];
  for (const entry of list) {
    if (!entry || typeof entry !== 'object') continue;
    if (entry.type !== undefined && entry.type !== 'sgv' && entry.type !== 'svg') continue;
    const sgv = Number(entry.sgv);
    const date = Number(entry.date ?? Date.parse(entry.dateString ?? ''));
    if (!Number.isFinite(sgv) || sgv < MIN_SGV || sgv > MAX_SGV) continue;
    if (!Number.isFinite(date) || date <= 0) continue;
    const delta = Number(entry.delta);
    readings.push({
      sgv: Math.round(sgv),
      date,
      direction: typeof entry.direction === 'string' ? entry.direction : null,
      delta:
        entry.delta === null || entry.delta === undefined || !Number.isFinite(delta) ? null : delta,
    });
  }
  return readings.sort((a, b) => a.date - b.date);
}

/** Alert level key for a value, from the user's thresholds. */
export function levelOf(sgv, config) {
  if (sgv < config.very_low) return 'very_low';
  if (sgv < config.low) return 'low';
  if (sgv > config.very_high) return 'very_high';
  if (sgv > config.high) return 'high';
  return 'normal';
}

/** Trend text for a Nightscout direction ('?' when unknown). */
export function trendText(direction) {
  return TREND_TEXT[direction] ?? '? inconnue';
}

/** Trend index for a Nightscout direction (0 when unknown). */
export function trendIndex(direction) {
  return TREND_INDEX[direction] ?? 0;
}
