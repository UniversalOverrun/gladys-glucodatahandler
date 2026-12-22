import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { validateWidgetContent } from '@gladysassistant/integration-sdk';
import { createFakeGladys } from '@gladysassistant/integration-sdk/testing';
import { registerHandlers } from '../src/app.js';
import { FEATURE, WIDGET_KEY, deviceIds, memoryStorage } from '../src/sensor.js';
import { DEFAULT_INTERVAL } from '../src/widget.js';

const MIN = 60_000;
const T0 = Date.parse('2026-12-21T10:00:00Z');

async function setup() {
  const clock = { now: T0 };
  const gladys = createFakeGladys();
  registerHandlers(gladys, { storage: memoryStorage(), now: () => clock.now });
  await gladys.connect();
  const content = async (settings) =>
    (await gladys.fake.widgetGet(WIDGET_KEY, { settings })).data.content;
  const send = (entry) =>
    gladys.fake.webhook('nightscout', { body: JSON.stringify([{ type: 'sgv', ...entry }]) });
  return { clock, gladys, content, send };
}

test('the widget waits for a first value', async () => {
  const { content } = await setup();
  const result = await content();
  assert.deepEqual(validateWidgetContent(result), []);
  assert.match(result.components[0].text.fr, /première valeur/);
});

test('the widget shows the value, the arrow, the delta and the history', async () => {
  const { clock, gladys, content, send } = await setup();
  await send({ sgv: 190, date: T0, direction: 'FortyFiveUp', delta: 6.2 });
  assert.deepEqual(gladys.fake.widgetRefreshes, [WIDGET_KEY]);
  clock.now += 3 * MIN;
  const result = await content({ interval: 'last-day' });
  assert.deepEqual(validateWidgetContent(result), []);
  const [value, arrow, delta, chart, caption] = result.components;
  assert.equal(value.value, 190);
  assert.equal(value.color, 'warning');
  assert.equal(arrow.value, '↗');
  assert.equal(delta.value, '+6');
  assert.deepEqual(chart.device_features, [deviceIds(gladys).feature(FEATURE.GLUCOSE)]);
  assert.equal(chart.interval, 'last-day');
  assert.match(caption.text.fr, /il y a 3 min/);
});

test('lost data does not look like a current value', async () => {
  const { clock, gladys, content, send } = await setup();
  await send({ sgv: 110, date: T0, direction: 'Flat', delta: 0 });
  clock.now += 20 * MIN;
  await gladys.fake.poll({ external_id: deviceIds(gladys).device });
  const result = await content();
  assert.deepEqual(validateWidgetContent(result), []);
  assert.equal(result.components[0].color, 'neutral');
  assert.equal(result.components.filter((c) => c.type === 'value').length, 1);
  assert.match(result.components.at(-1).text.fr, /Données perdues/);
});

test('the manifest declares the widget and its default interval', async () => {
  const manifest = JSON.parse(
    await readFile(new URL('../gladys-assistant-integration.json', import.meta.url), 'utf8'),
  );
  assert.deepEqual(
    manifest.widgets.map((w) => w.key),
    [WIDGET_KEY],
  );
  assert.equal(manifest.widgets[0].settings[0].default, DEFAULT_INTERVAL);
});
