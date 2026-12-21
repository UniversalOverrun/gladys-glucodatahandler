// -----------------------------------------------------------------------------
// Local mode: read GlucoDataHandler's xDrip+-compatible web service
// (http://<phone>:17580/sgv.json) over the home network.
// -----------------------------------------------------------------------------

import { hashSecret, parseEntries } from './glucose.js';
import { localBaseUrl } from './config.js';

const TIMEOUT_MS = 5000;

/**
 * Fetch the latest readings from the phone.
 * @returns {Promise<ReturnType<typeof parseEntries>>}
 */
export async function fetchLocalReadings(config, fetchImpl = fetch) {
  const base = localBaseUrl(config);
  if (!base) throw new Error('phone address not configured');
  const headers = { Accept: 'application/json' };
  if (config.api_secret) headers['api-secret'] = hashSecret(config.api_secret);
  const response = await fetchImpl(`${base}/sgv.json?count=3`, {
    headers,
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  if (response.status === 401) throw new Error('invalid api secret');
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  // GlucoDataHandler answers the plain text "Error" when it has no value yet.
  return parseEntries(await response.text());
}
