// -----------------------------------------------------------------------------
// What the container writes at the default level (info): the life of the
// units and of Gladys, never one line per reading, and a repeated failure
// once.
// -----------------------------------------------------------------------------

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { GladysApiError } from '@gladysassistant/integration-sdk';
import { FEATURE_KEYS } from '../src/devices.js';
import { FIXTURES, createAll, createWorld, featureId, startUnits } from './helpers/world.js';

/** Everything written on stdout and stderr while `fn` runs, at `level`. */
async function capture(t, fn, level = 'info') {
  const lines = [];
  const previous = process.env.LOG_LEVEL;
  process.env.LOG_LEVEL = level;
  // Only the logger's lines ("[2026-...Z] [INFO] ..."); the rest (the test
  // reporter writes on stdout too) goes through.
  const original = { stdout: process.stdout.write, stderr: process.stderr.write };
  const writer = (stream) =>
    function write(chunk, ...rest) {
      const text = String(chunk);
      if (/^\[\d{4}-/.test(text)) {
        lines.push(...text.split('\n').filter(Boolean));
        return true;
      }
      return original[stream].call(process[stream], chunk, ...rest);
    };
  const stdout = t.mock.method(process.stdout, 'write', writer('stdout'));
  const stderr = t.mock.method(process.stderr, 'write', writer('stderr'));
  try {
    await fn();
  } finally {
    stdout.mock.restore();
    stderr.mock.restore();
    process.env.LOG_LEVEL = previous;
  }
  return lines;
}

async function createdWorld(t, options) {
  const world = await createWorld(options);
  t.after(() => world.close());
  await createAll(world);
  return world;
}

const co2 = (world) =>
  world.fake.lastState(featureId(world.gladys, FIXTURES.CO2_IAQ, FEATURE_KEYS.CO2));

async function poll(world, rounds = 1) {
  for (let round = 0; round < rounds; round += 1) {
    world.clock.now += 60_000;
    await world.hub.pollAll();
  }
  await world.hub.idle();
}

test('logs: normal reads, with changes, write nothing at the info level', async (t) => {
  const world = await createdWorld(t);
  const [unit] = world.units;
  const lines = await capture(t, async () => {
    for (const ppm of ['540', '560', '580', '580']) {
      unit.set('CO2', ppm);
      await poll(world);
    }
  });
  assert.equal(co2(world), 580);
  assert.deepEqual(lines, []);
});

test('logs: a command from the user is one line', async (t) => {
  const world = await createdWorld(t);
  const device = world.fake.discoveredDevices[0];
  const feature = device.features.find((f) => f.external_id.endsWith(':ventilation-level'));
  const lines = await capture(t, async () => {
    await world.fake.setValue(device, feature, 4);
  });
  assert.equal(lines.length, 1, lines.join('\n'));
  assert.match(lines[0], /\[INFO\].*Renson Endura Delta: ventilation level Level4/);
});

test('logs: Gladys refusing the states is said once, and its return once', async (t) => {
  const world = await createdWorld(t);
  const [unit] = world.units;
  const refusal = t.mock.method(world.gladys, 'publishChangedStates', async () => {
    throw new GladysApiError(503, 'SERVICE_UNAVAILABLE', 'Gladys is restarting');
  });
  const failing = await capture(t, async () => {
    for (const ppm of ['600', '700', '800']) {
      unit.set('CO2', ppm);
      await poll(world);
    }
  });
  assert.equal(failing.length, 1, failing.join('\n'));
  assert.match(failing[0], /\[WARN\].*Gladys does not take the Renson updates/);

  refusal.mock.restore();
  const back = await capture(t, () => poll(world, 2));
  assert.equal(back.length, 1, back.join('\n'));
  assert.match(back[0], /\[INFO\].*Gladys takes the Renson updates again/);
  assert.equal(co2(world), 800);
});

test('logs: a unit going away and coming back is one line each way', async (t) => {
  const world = await createdWorld(t);
  const [unit] = world.units;
  unit.down = true;
  const away = await capture(t, () => poll(world, 5));
  assert.equal(away.length, 1, away.join('\n'));
  assert.match(away[0], /\[WARN\].*Renson unit at 127\.0\.0\.1:\d+: .*does not answer/);
  unit.down = false;
  const back = await capture(t, () => poll(world));
  assert.equal(back.length, 1, back.join('\n'));
  assert.match(back[0], /\[INFO\].*Renson Endura Delta answers again/);
});

test('logs: an address where nothing answers is said once', async (t) => {
  const units = await startUnits([FIXTURES.CO2_IAQ]);
  units[0].down = true;
  const lines = await capture(t, async () => {
    const world = await createWorld({ units });
    t.after(() => world.close());
    await poll(world, 4);
  });
  const warnings = lines.filter((line) => line.includes('does not answer'));
  assert.equal(warnings.length, 1, lines.join('\n'));
});
