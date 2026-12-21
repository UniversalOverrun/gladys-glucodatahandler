// -----------------------------------------------------------------------------
// Integration configuration: defaults (mirroring the manifest `default`
// values, checked by test/manifest.test.js) and normalization.
// -----------------------------------------------------------------------------

export const DEFAULT_CONFIG = {
  // Local mode: address of the phone running GlucoDataHandler (empty = off).
  phone_address: '',
  // Optional API secret set in GlucoDataHandler (plain text, hashed on use).
  api_secret: '',
  // Thresholds in mg/dL.
  very_low: 54,
  low: 70,
  high: 180,
  very_high: 250,
  // Minutes without a new value before the data is flagged as lost.
  stale_minutes: 15,
};

const NUMBER_KEYS = ['very_low', 'low', 'high', 'very_high', 'stale_minutes'];

/** Merge the user config with the defaults, forcing the types. */
export function normalizeConfig(raw = {}) {
  const config = { ...DEFAULT_CONFIG, ...raw };
  for (const key of NUMBER_KEYS) {
    const value = Number(raw[key]);
    config[key] =
      raw[key] === undefined || raw[key] === '' || !Number.isFinite(value)
        ? DEFAULT_CONFIG[key]
        : value;
  }
  config.phone_address = String(raw.phone_address ?? '').trim();
  config.api_secret = String(raw.api_secret ?? '');
  return config;
}

/**
 * Base URL of GlucoDataHandler's local web service, or null when the local
 * mode is off. Accepts "192.168.1.20", "192.168.1.20:17580" or a full URL.
 */
export function localBaseUrl(config) {
  const address = config.phone_address;
  if (!address) return null;
  const withScheme = /^https?:\/\//i.test(address) ? address : `http://${address}`;
  let url;
  try {
    url = new URL(withScheme);
  } catch {
    return null;
  }
  if (!url.port) url.port = '17580';
  return `${url.protocol}//${url.host}`;
}
