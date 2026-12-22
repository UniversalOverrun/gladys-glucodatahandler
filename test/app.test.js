import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createFakeGladys } from '@gladysassistant/integration-sdk/testing';
import { registerHandlers, uploadUrlFor } from '../src/app.js';
import { FEATURE, buildDevice, deviceIds, memoryStorage } from '../src/sensor.js';
import { hashSecret } from '../src/glucose.js';

const MIN = 60_000;
const T0 = Date.parse('2026-12-21T10:00:00Z');

async function setup({
  config = {},
  fetchImpl,
  now = () => T0 + 10 * MIN,
  storage,
  testTimeoutMs,
} = {}) {
  const gladys = createFakeGladys();
  gladys.fake.config = config;
  const app = registerHandlers(gladys, {
    storage: storage ?? memoryStorage(),
    fetchImpl,
    now,
    testTimeoutMs,
  });
  await gladys.connect();
  const ids = deviceIds(gladys);
  const device = { ...buildDevice(gladys), features: buildDevice(gladys).features };
  return { gladys, app, ids, device };
}

const upload = (...values) =>
  JSON.stringify(
    values.map(([sgv, minutes, direction]) => ({
      sgv,
      date: T0 + minutes * MIN,
      type: 'sgv',
      direction,
    })),
  );

test('Gladys accepts the device and every feature has the required columns', async () => {
  const { gladys } = await setup();
  assert.equal(gladys.fake.discoveredDevices.length, 1);
  for (const f of gladys.fake.discoveredDevices[0].features) {
    assert.ok(f.name && Number.isFinite(f.min) && Number.isFinite(f.max) && f.min <= f.max, f.name);
    assert.equal(typeof f.read_only, 'boolean');
    assert.equal(typeof f.has_feedback, 'boolean');
  }
});

test('a webhook upload publishes glucose, trend, level and fires the scene trigger', async () => {
  const { gladys, ids } = await setup();
  await gladys.fake.webhook('nightscout', {
    method: 'POST',
    body: upload([150, 5, 'Flat'], [160, 10, 'FortyFiveUp']),
  });
  assert.equal(gladys.fake.lastState(ids.feature(FEATURE.GLUCOSE)), 160);
  assert.equal(gladys.fake.lastState(ids.feature(FEATURE.TREND_INDEX)), 1);
  assert.equal(gladys.fake.lastState(ids.feature(FEATURE.LEVEL)), 0);
  assert.equal(gladys.fake.lastState(ids.feature(FEATURE.DELTA)), 10);
  assert.match(gladys.fake.lastState(ids.feature(FEATURE.TREND)), /hausse/);
  // The older value of the batch goes to the history with its own date.
  const past = gladys.fake.states.find((s) => s.created_at);
  assert.equal(past.state, 150);
  assert.deepEqual(
    gladys.fake.sceneEvents.map((e) => e.data.level),
    ['normal'],
  );
});

test('duplicates are ignored and a level change fires once', async () => {
  const { gladys } = await setup();
  await gladys.fake.webhook('nightscout', { body: upload([100, 5]) });
  await gladys.fake.webhook('nightscout', { body: upload([100, 5]) });
  await gladys.fake.webhook('nightscout', { body: upload([65, 10, 'SingleDown']) });
  await gladys.fake.webhook('nightscout', { body: upload([60, 11, 'SingleDown']) });
  const events = gladys.fake.sceneEvents.map((e) => [e.data.previous_level, e.data.level]);
  assert.deepEqual(events, [
    [null, 'normal'],
    ['normal', 'low'],
  ]);
  assert.equal(gladys.fake.sceneEvents[1].data.glucose, 65);
});

test('the local mode reads the phone with the hashed secret', async () => {
  const calls = [];
  const fetchImpl = async (url, options) => {
    calls.push({ url, options });
    return new Response(
      JSON.stringify([{ date: T0 + 9 * MIN, sgv: 250, direction: 'SingleUp', delta: 12 }]),
    );
  };
  const { gladys, ids, device } = await setup({
    config: { phone_address: '192.168.1.42', api_secret: 'secret' },
    fetchImpl,
  });
  await gladys.fake.poll(device);
  assert.equal(calls[0].url, 'http://192.168.1.42:17580/sgv.json?count=3');
  assert.equal(calls[0].options.headers['api-secret'], hashSecret('secret'));
  assert.equal(gladys.fake.lastState(ids.feature(FEATURE.GLUCOSE)), 250);
  assert.equal(gladys.fake.lastState(ids.feature(FEATURE.LEVEL)), 1);
});

test('a phone away from home is not an error', async () => {
  const fetchImpl = async () => {
    throw new Error('connect EHOSTUNREACH');
  };
  const { gladys, device } = await setup({ config: { phone_address: '192.168.1.42' }, fetchImpl });
  const ack = await gladys.fake.poll(device);
  assert.equal(ack.success, true);
});

test('data is flagged as lost after stale_minutes, then recovers', async () => {
  let now = T0 + 6 * MIN;
  const { gladys, ids, device } = await setup({ now: () => now });
  await gladys.fake.webhook('nightscout', { body: upload([120, 5]) });
  now = T0 + 25 * MIN;
  await gladys.fake.poll(device);
  await gladys.fake.poll(device);
  assert.equal(gladys.fake.lastState(ids.feature(FEATURE.DATA_LOST)), 1);
  await gladys.fake.webhook('nightscout', { body: upload([125, 24]) });
  assert.equal(gladys.fake.lastState(ids.feature(FEATURE.DATA_LOST)), 0);
  assert.deepEqual(
    gladys.fake.sceneEvents.map((e) => e.data.level),
    ['normal', 'no_data', 'normal'],
  );
});

test('a restart does not fire the trigger again', async () => {
  const storage = memoryStorage();
  const first = await setup({ storage });
  await first.gladys.fake.webhook('nightscout', { body: upload([200, 5]) });
  const second = await setup({ storage });
  await second.gladys.fake.webhook('nightscout', { body: upload([200, 5], [205, 10]) });
  assert.equal(second.gladys.fake.sceneEvents.length, 0);
  assert.equal(second.gladys.fake.lastState(second.ids.feature(FEATURE.GLUCOSE)), 205);
});

test('show_setup gives the URL to paste in GlucoDataHandler', async () => {
  const { gladys } = await setup();
  let ack = await gladys.fake.action('show_setup');
  assert.match(ack.data.message.fr, /pas activés/);
  await gladys.fake.webhookUpdated({
    available: true,
    webhooks: [
      { key: 'nightscout', mode: 'fire_and_forget', url: 'https://plus.example/hook/abc' },
    ],
  });
  ack = await gladys.fake.action('show_setup');
  assert.match(ack.data.message.fr, /https:\/\/plus\.example\/hook\/abc\?gdh=/);
});

test('the upload URL swallows the path GlucoDataHandler appends', () => {
  assert.equal(uploadUrlFor('https://x/h') + '/api/v1/entries', 'https://x/h?gdh=/api/v1/entries');
  assert.equal(uploadUrlFor('https://x/h?k=1'), 'https://x/h?k=1&gdh=');
});

test('connection status asks for a setup when nothing is configured', async () => {
  const { gladys } = await setup();
  assert.equal(gladys.fake.connectionStatus.connected, false);
  await gladys.fake.configUpdated({ phone_address: '192.168.1.42' });
  assert.equal(gladys.fake.connectionStatus.connected, true);
});

test('values read before the device is added show up once it is created', async () => {
  const fetchImpl = async () =>
    new Response(JSON.stringify([{ date: T0 + 9 * MIN, sgv: 174, direction: 'Flat', delta: 2 }]));
  const { gladys, ids, device } = await setup({
    config: { phone_address: '192.168.1.14' },
    fetchImpl,
  });
  // Like the real Gladys: states of a device not created yet are dropped.
  const published = () =>
    gladys.fake.states.filter((s) => s.device_feature_external_id === ids.feature(FEATURE.GLUCOSE));
  const before = published().length;
  await gladys.fake.action('test_local');
  await gladys.fake.deviceCreated(device);
  assert.ok(published().length > before);
  assert.equal(gladys.fake.lastState(ids.feature(FEATURE.GLUCOSE)), 174);
  assert.match(gladys.fake.lastState(ids.feature(FEATURE.TREND)), /stable/);
});

const PLUS = {
  available: true,
  webhooks: [{ key: 'nightscout', mode: 'fire_and_forget', url: 'https://plus.example/hook/abc' }],
};

test('test_plus asks for the Open API key when the webhooks are off', async () => {
  const { gladys } = await setup();
  const ack = await gladys.fake.action('test_plus');
  assert.match(ack.data.message.fr, /pas activés/);
});

test('test_plus goes through Gladys Plus and back without adding a value', async () => {
  let now = T0 + 10 * MIN;
  const calls = [];
  const env = await setup({
    now: () => now,
    fetchImpl: async (url, options) => {
      calls.push(url);
      await env.gladys.fake.webhook('nightscout', { method: 'POST', body: options.body });
      return new Response('{}');
    },
  });
  const { gladys } = env;
  await gladys.fake.webhookUpdated(PLUS);

  let ack = await gladys.fake.action('test_plus');
  assert.equal(calls[0], 'https://plus.example/hook/abc?gdh=/api/v1/entries');
  assert.match(ack.data.message.fr, /fonctionne, mais le téléphone n'a encore rien envoyé/);
  assert.equal(gladys.fake.states.length, 0);

  await gladys.fake.webhook('nightscout', { method: 'POST', body: upload([120, 9]) });
  now += 3 * MIN;
  ack = await gladys.fake.action('test_plus');
  assert.match(ack.data.message.fr, /il y a 3 min/);
});

test('test_plus explains each failure without showing the secret URL', async () => {
  const cases = [
    [async () => new Response('', { status: 401 }), /HTTP 401/],
    [async () => new Response('{}'), /pas revenu/],
    [
      async (url) => {
        throw new Error(`cannot reach ${url}`);
      },
      /ne répond pas/,
    ],
  ];
  for (const [fetchImpl, expected] of cases) {
    const { gladys } = await setup({ fetchImpl, testTimeoutMs: 50 });
    await gladys.fake.webhookUpdated(PLUS);
    const { message } = (await gladys.fake.action('test_plus')).data;
    assert.match(message.fr, expected);
    assert.doesNotMatch(message.fr + message.en, /plus\.example/);
  }
});

test('test_local fetches the value now and says whether it is new', async () => {
  const fetchImpl = async () =>
    new Response(JSON.stringify([{ date: T0 + 8 * MIN, sgv: 131, direction: 'Flat' }]));
  const { gladys, ids } = await setup({ fetchImpl });
  await gladys.fake.configUpdated({ phone_address: '192.168.1.42' });
  let ack = await gladys.fake.action('test_local');
  assert.match(ack.data.message.fr, /131 mg\/dL, il y a 2 min \(nouvelle valeur/);
  assert.equal(gladys.fake.lastState(ids.feature(FEATURE.GLUCOSE)), 131);
  ack = await gladys.fake.action('test_local');
  assert.match(ack.data.message.fr, /l'avait déjà/);
});
