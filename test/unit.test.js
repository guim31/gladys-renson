// -----------------------------------------------------------------------------
// The Renson API client and the reading of its values: the real answer of the
// library tests, the formats of the level, mode and timer fields, and the
// failures of a unit (no answer, HTTP error, not a Renson unit).
// -----------------------------------------------------------------------------

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseHosts } from '../src/config.js';
import { RensonClient, RensonError, parseItems } from '../src/renson/client.js';
import { describeUnit, macId, modeOf, readingsOf, timerOf } from '../src/renson/unit.js';
import { FIXTURES, FakeRenson, loadFixture } from './helpers/fakeRenson.js';

const values = (fixture) => parseItems(loadFixture(fixture).ModifiedItems);

test('unit: identity and sensors of the real answer', () => {
  assert.deepEqual(describeUnit(values(FIXTURES.CO2_IAQ)), {
    id: '0a1b2c3d4e5f',
    deviceType: 'ED 330 T2/B2 L SHT IAQ CO2 W02',
    name: 'Endura Delta',
    firmware: '0.0.67',
    caps: { co2: true, iaq: true },
  });
  assert.deepEqual(describeUnit(values(FIXTURES.BASIC)).caps, { co2: false, iaq: false });
  // A unit that does not give its type keeps the sensors it reports.
  const bare = new Map([['CO2', '500']]);
  assert.deepEqual(describeUnit(bare).caps, { co2: true, iaq: false });
});

test('unit: readings of the real answer (as the library reads them)', () => {
  const readings = readingsOf(values(FIXTURES.CO2_IAQ));
  assert.equal(readings.co2, 533);
  assert.equal(readings.iaq, 2496);
  assert.equal(readings.level, 3);
  assert.equal(readings.mode, 'auto');
  assert.equal(readings.timer, null);
  assert.equal(readings.indoorTemperature, 23.7);
  assert.equal(readings.outdoorTemperature, 23);
  assert.equal(readings.humidity, 66.5);
  assert.equal(readings.filterDays, 149);
  assert.equal(readings.filterPreset, 180);
  assert.equal(readings.filterLife, 83);
  assert.equal(readings.bypass, true);
  assert.equal(readings.bypassLevel, 100);
  assert.equal(readings.frostProtection, false);
});

test('unit: only the first index of a repeated name counts', () => {
  const parsed = parseItems([
    { Name: 'Week program time', Index: [0, 0, 1], Value: '22:00' },
    { Name: 'Week program time', Index: [0, 0, 0], Value: '7:00' },
    { Name: 'Week program time', Index: [0, 1, 0], Value: '8:00' },
  ]);
  assert.equal(parsed.get('Week program time'), '7:00');
});

test('unit: level, mode and timer formats', () => {
  const level = (current, breeze = 'Level3') =>
    readingsOf(
      new Map([
        ['Current ventilation level', current],
        ['Breeze level', breeze],
      ]),
    ).level;
  assert.equal(level('Auto Level3'), 3);
  assert.equal(level('Manual Level1'), 1);
  assert.equal(level('Timer Level4'), 4);
  assert.equal(level('Holiday'), 0);
  assert.equal(level('Breeze', 'Level2'), 2);
  assert.equal(level('Something else'), undefined);
  assert.equal(modeOf('Off'), 'auto');
  assert.equal(modeOf('Level2'), 'manual');
  assert.equal(modeOf('Breeze'), 'breeze');
  assert.equal(modeOf('Holiday'), 'holiday');
  assert.equal(modeOf(''), undefined);
  assert.deepEqual(timerOf('25 min Level4'), { minutes: 25, level: 4 });
  assert.equal(timerOf('0 min Level4'), null);
  assert.equal(macId('11:22:AA:BC:B2:45'), '1122aabcb245');
  assert.equal(macId('00:00:00:00:00:00'), null);
  assert.equal(macId(''), null);
});

test('unit: out-of-range values are not readings', () => {
  const readings = readingsOf(
    new Map([
      ['T21', '-83.5'],
      ['RH11', '140'],
      ['CO2', 'n/a'],
    ]),
  );
  assert.equal(readings.outdoorTemperature, undefined);
  assert.equal(readings.humidity, undefined);
  assert.equal(readings.co2, undefined);
});

test('client: reads and writes the fake unit', async (t) => {
  const unit = await new FakeRenson().start();
  t.after(() => unit.close());
  const client = new RensonClient({ host: unit.host, port: unit.port });
  const read = await client.readAll();
  assert.equal(read.get('MAC'), '0A:1B:2C:3D:4E:5F');
  await client.setVar('Manual level', 'Level4');
  assert.equal(unit.get('Current ventilation level'), 'Manual Level4');
});

test('client: failures are RensonErrors with a code', async (t) => {
  const unit = await new FakeRenson().start();
  t.after(() => unit.close());
  const client = new RensonClient({ host: unit.host, port: unit.port }, { timeoutMs: 300 });
  unit.status = 503;
  await assert.rejects(
    client.readAll(),
    (err) => err instanceof RensonError && err.code === 'http',
  );
  await assert.rejects(client.setVar('Manual level', 'Level1'), { code: 'http' });
  unit.status = 200;
  unit.down = true;
  await assert.rejects(client.readAll(), { code: 'unreachable' });
  const closed = new RensonClient({ host: '127.0.0.1', port: 1 }, { timeoutMs: 300 });
  await assert.rejects(closed.readAll(), { code: 'unreachable' });
  const other = new RensonClient(
    { host: 'x', port: 80 },
    { fetch: async () => new Response('{"hello":1}', { status: 200 }) },
  );
  await assert.rejects(other.readAll(), { code: 'format' });
  const html = new RensonClient(
    { host: 'x', port: 80 },
    { fetch: async () => new Response('<html>', { status: 200 }) },
  );
  await assert.rejects(html.readAll(), { code: 'format' });
});

test('config: addresses, names and ports', () => {
  assert.deepEqual(
    parseHosts('192.0.2.10, 192.0.2.011;renson.local\nhttp://192.0.2.12:8080/ 300.1.1.1 a_b'),
    {
      hosts: [
        { host: '192.0.2.10', port: 80 },
        { host: '192.0.2.11', port: 80 },
        { host: 'renson.local', port: 80 },
        { host: '192.0.2.12', port: 8080 },
      ],
      invalid: ['300.1.1.1', 'a_b'],
    },
  );
  assert.deepEqual(parseHosts(undefined), { hosts: [], invalid: [] });
  assert.deepEqual(parseHosts('192.0.2.10:0').invalid, ['192.0.2.10:0']);
});
