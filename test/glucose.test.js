import { test } from 'node:test';
import assert from 'node:assert/strict';
import { hashSecret, levelOf, parseEntries, trendIndex, trendText } from '../src/glucose.js';
import { DEFAULT_CONFIG, localBaseUrl, normalizeConfig } from '../src/config.js';

test('parseEntries reads a GlucoDataHandler Nightscout upload, oldest first', () => {
  const body = JSON.stringify([
    { sgv: 120, date: 2000, type: 'sgv', direction: 'Flat', delta: 1.5 },
    { sgv: 110, date: 1000, type: 'sgv', direction: 'FortyFiveDown', delta: -4 },
  ]);
  assert.deepEqual(parseEntries(body), [
    { sgv: 110, date: 1000, direction: 'FortyFiveDown', delta: -4 },
    { sgv: 120, date: 2000, direction: 'Flat', delta: 1.5 },
  ]);
});

test('parseEntries reads the local web service (type "svg", brief mode)', () => {
  const entries = parseEntries([
    { date: 3000, sgv: 95, delta: -2, direction: 'Flat', type: 'svg' },
    { date: 2000, sgv: 97 },
  ]);
  assert.equal(entries.length, 2);
  assert.equal(entries[1].sgv, 95);
  assert.equal(entries[0].delta, null);
  assert.equal(entries[0].direction, null);
});

test('parseEntries drops errors and junk', () => {
  assert.deepEqual(parseEntries('Error'), []);
  assert.deepEqual(parseEntries(null), []);
  assert.deepEqual(
    parseEntries([
      { sgv: 5, date: 1 },
      { sgv: 'x', date: 1 },
      { sgv: 100 },
      { type: 'mbg', sgv: 100, date: 1 },
    ]),
    [],
  );
});

test('levelOf follows the thresholds', () => {
  const c = DEFAULT_CONFIG;
  assert.equal(levelOf(50, c), 'very_low');
  assert.equal(levelOf(54, c), 'low');
  assert.equal(levelOf(69, c), 'low');
  assert.equal(levelOf(70, c), 'normal');
  assert.equal(levelOf(180, c), 'normal');
  assert.equal(levelOf(181, c), 'high');
  assert.equal(levelOf(251, c), 'very_high');
});

test('trend helpers', () => {
  assert.equal(trendIndex('DoubleUp'), 3);
  assert.equal(trendIndex('nope'), 0);
  assert.match(trendText('SingleDown'), /baisse/);
});

test('hashSecret is the SHA-1 GlucoDataHandler expects', () => {
  assert.equal(hashSecret('secret'), 'e5e9fa1ba31ecd1ae84f75caaa474f3a663f05f4');
});

test('localBaseUrl accepts an IP, an IP with port or a URL', () => {
  assert.equal(localBaseUrl(normalizeConfig({ phone_address: '' })), null);
  assert.equal(
    localBaseUrl(normalizeConfig({ phone_address: '192.168.1.42' })),
    'http://192.168.1.42:17580',
  );
  assert.equal(
    localBaseUrl(normalizeConfig({ phone_address: '192.168.1.42:8080' })),
    'http://192.168.1.42:8080',
  );
  assert.equal(
    localBaseUrl(normalizeConfig({ phone_address: ' http://phone.lan:17580/ ' })),
    'http://phone.lan:17580',
  );
});

test('normalizeConfig falls back to the defaults', () => {
  const c = normalizeConfig({ low: '65', high: '', stale_minutes: 'abc' });
  assert.equal(c.low, 65);
  assert.equal(c.high, 180);
  assert.equal(c.stale_minutes, 15);
});
