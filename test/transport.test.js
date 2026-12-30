import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createFakeGladys } from '@gladysassistant/integration-sdk/testing';
import { registerHandlers } from '../src/app.js';
import { buildDevice, deviceIds, memoryStorage } from '../src/sensor.js';

const MIN = 60_000;
const T0 = Date.parse('2026-12-21T10:00:00Z');

// A house with a phone whose Wi-Fi answer and clock the test drives.
async function setup({ phone_address = '192.168.1.42', state = null } = {}) {
  const world = { now: T0, phone: 'away' };
  const reading = () => ({ sgv: 120, date: world.now - MIN, type: 'sgv', direction: 'Flat' });
  const fetchImpl = async () => {
    if (world.phone === 'away') throw new Error('connect EHOSTUNREACH');
    if (world.phone === 'refuses') return new Response('', { status: 401 });
    if (world.phone === 'empty') return new Response('Error');
    return new Response(JSON.stringify([reading()]));
  };
  const gladys = createFakeGladys();
  gladys.fake.config = { phone_address };
  registerHandlers(gladys, {
    storage: memoryStorage(state),
    fetchImpl,
    now: () => world.now,
  });
  await gladys.connect();
  const device = buildDevice(gladys);
  return {
    gladys,
    world,
    device,
    poll: () => gladys.fake.poll(device),
    upload: () => gladys.fake.webhook('nightscout', { body: JSON.stringify([reading()]) }),
    badge: () => gladys.fake.transports.at(-1),
  };
}

test('the badge is Local while the phone answers over Wi-Fi, even with Gladys Plus', async () => {
  const { gladys, world, poll, upload, badge } = await setup();
  world.phone = 'home';
  await poll();
  await upload();
  assert.deepEqual(badge(), {
    device_external_id: deviceIds(gladys).device,
    transport: 'local',
  });
});

test('the badge turns to Cloud, not degraded, when the phone leaves home', async () => {
  const { world, poll, upload, badge } = await setup();
  world.phone = 'home';
  await poll();
  world.phone = 'away';
  world.now += MIN;
  await upload();
  assert.equal(badge().transport, 'local', 'one missed read does not switch the badge');
  world.now += 5 * MIN;
  await upload();
  assert.equal(badge().transport, 'cloud');
  assert.equal(badge().degraded, undefined);
});

test('a phone refusing the secret is degraded, with the reason', async () => {
  const { world, poll, upload, badge } = await setup();
  world.phone = 'refuses';
  await poll();
  assert.equal(badge().transport, 'local');
  assert.equal(badge().degraded, true);
  assert.match(badge().message.fr, /secret API/);
  await upload();
  assert.equal(badge().transport, 'cloud');
  assert.equal(badge().degraded, true);
  world.phone = 'home';
  await poll();
  assert.equal(badge().transport, 'local');
  assert.equal(badge().degraded, undefined);
});

test('a phone answering without a recent value is degraded', async () => {
  const { world, poll, badge } = await setup();
  world.phone = 'empty';
  await poll();
  assert.equal(badge().transport, 'local');
  assert.match(badge().message.fr, /pas de glycémie récente/);
});

test('the badge is Unreachable once no road brings values any more', async () => {
  const { world, poll, upload, badge } = await setup({ phone_address: '' });
  await upload();
  assert.equal(badge().transport, 'cloud');
  world.now += 20 * MIN;
  await poll();
  assert.equal(badge().transport, 'unreachable');
});

test('a restart keeps the badge until something is known', async () => {
  const state = { date: T0 - 2 * MIN, sgv: 120, level: 'normal', lost: false };
  const { gladys, poll } = await setup({ state });
  await poll();
  assert.deepEqual(gladys.fake.transports, []);
});

test('the badge is sent when it changes, and again once the device is added', async () => {
  const { gladys, world, device, poll } = await setup();
  world.phone = 'home';
  await poll();
  const count = gladys.fake.transports.length;
  await poll();
  assert.equal(gladys.fake.transports.length, count);
  await gladys.fake.deviceCreated(device);
  assert.equal(gladys.fake.transports.length, count + 1);
});

test('a badge Gladys refuses never blocks the glucose, and is retried', async () => {
  const { gladys, world, poll } = await setup();
  const publishTransports = gladys.publishTransports.bind(gladys);
  gladys.publishTransports = async () => {
    throw new Error('HTTP 500');
  };
  world.phone = 'home';
  const ack = await poll();
  assert.equal(ack.success, true);
  gladys.publishTransports = publishTransports;
  await poll();
  assert.equal(gladys.fake.transports.at(-1).transport, 'local');
});
