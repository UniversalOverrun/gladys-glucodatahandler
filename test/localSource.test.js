import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { fetchLocalReadings } from '../src/localSource.js';
import { hashSecret } from '../src/glucose.js';
import { normalizeConfig } from '../src/config.js';

// A stand-in for GlucoDataHandler's local web server, on a real socket.
async function withServer(handler, run) {
  const server = createServer(handler);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  try {
    await run(`127.0.0.1:${server.address().port}`);
  } finally {
    server.close();
  }
}

test('reads /sgv.json and sends the hashed secret', async () => {
  await withServer(
    (req, res) => {
      if (req.url !== '/sgv.json?count=3' || req.headers['api-secret'] !== hashSecret('s3cret')) {
        res.writeHead(401).end('Invalid api-secret');
        return;
      }
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(
        '[{"date":1766311200000,"sgv":142,"delta":3.0,"direction":"Flat","units_hint":"mgdl"}]',
      );
    },
    async (address) => {
      const readings = await fetchLocalReadings(
        normalizeConfig({ phone_address: address, api_secret: 's3cret' }),
      );
      assert.deepEqual(readings, [{ sgv: 142, date: 1766311200000, direction: 'Flat', delta: 3 }]);
      await assert.rejects(
        fetchLocalReadings(normalizeConfig({ phone_address: address, api_secret: 'wrong' })),
        /invalid api secret/,
      );
    },
  );
});

test('the "Error" answer of a phone without value gives no reading', async () => {
  await withServer(
    (req, res) => res.writeHead(200).end('Error'),
    async (address) => {
      assert.deepEqual(await fetchLocalReadings(normalizeConfig({ phone_address: address })), []);
    },
  );
});
