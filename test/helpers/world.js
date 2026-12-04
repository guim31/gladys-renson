// -----------------------------------------------------------------------------
// A complete test world: the SDK's fake Gladys, fake Renson units on loopback
// HTTP servers, and a temporary /data, with the integration wired on top
// through registerHandlers. No timer runs unless asked: the tests read the
// units with `world.hub.pollAll()` or `world.hub.readAll()`, and move the
// injectable clock.
// -----------------------------------------------------------------------------

import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createFakeGladys } from '@gladysassistant/integration-sdk/testing';
import { registerHandlers } from '../../src/app.js';
import { macId } from '../../src/renson/unit.js';
import { Store } from '../../src/store.js';
import { FIXTURES, FakeRenson, loadFixture } from './fakeRenson.js';

// The integration logs every unit found; keep the test output readable.
process.env.LOG_LEVEL ??= 'silent';

export const START = Date.parse('2026-01-15T10:00:00Z');

/** Start fake units, one per fixture. */
export async function startUnits(fixtures = [FIXTURES.CO2_IAQ]) {
  return Promise.all(fixtures.map((fixture) => new FakeRenson(fixture).start()));
}

/**
 * @param {object} [options]
 * @param {FakeRenson[]} [options.units] running fake units (hosts default to them)
 * @param {object} [options.config] raw integration config
 * @param {Array} [options.created] devices already created in Gladys
 */
export async function createWorld({
  units,
  config = {},
  created = [],
  connect = true,
  dataDir = mkdtempSync(join(tmpdir(), 'gladys-renson-')),
  timings = {},
  timers = false,
} = {}) {
  const fakes = units ?? (await startUnits());
  const clock = { now: START };
  const gladys = createFakeGladys({
    config: { language: 'en', hosts: fakes.map((unit) => unit.address).join(', '), ...config },
    devices: created,
  });
  const app = registerHandlers(gladys, {
    store: new Store(dataDir),
    timers,
    timings: { requestTimeoutMs: 500, ...timings },
    now: () => clock.now,
  });
  const world = { gladys, fake: gladys.fake, app, hub: app.hub, units: fakes, clock, dataDir };
  world.close = async () => {
    await app.stop();
    await Promise.all(fakes.map((unit) => unit.close().catch(() => {})));
  };
  if (connect) {
    await gladys.connect();
    await app.ready;
  }
  return world;
}

export const unitId = (fixture) =>
  macId(loadFixture(fixture).ModifiedItems.find((item) => item.Name === 'MAC').Value);
export const deviceExternalId = (gladys, fixture) =>
  gladys.externalIds('ventilation', unitId(fixture)).device;
export const featureId = (gladys, fixture, key) =>
  gladys.externalIds('ventilation', unitId(fixture)).feature(key);

/** Add every discovered device in Gladys, as the user would. */
export async function createAll(world) {
  for (const device of world.fake.discoveredDevices) {
    await world.fake.deviceCreated(device);
  }
  await world.hub.idle();
}

export { FIXTURES, FakeRenson };
