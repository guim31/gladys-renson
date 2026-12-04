// -----------------------------------------------------------------------------
// The integration end to end, against the SDK's fake Gladys and fake Renson
// units on loopback HTTP servers: discovery, states, commands, scene actions,
// triggers, lost units, the container's own polling, and a restart.
// -----------------------------------------------------------------------------

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { FEATURE_KEYS } from '../src/devices.js';
import {
  FIXTURES,
  START,
  createAll,
  createWorld,
  deviceExternalId,
  featureId,
  startUnits,
  FakeRenson,
} from './helpers/world.js';

const { CO2_IAQ, BASIC } = FIXTURES;

async function createdWorld(t, options = {}) {
  const world = await createWorld(options);
  t.after(() => world.close());
  await createAll(world);
  return world;
}

const state = (world, fixture, key) => world.fake.lastState(featureId(world.gladys, fixture, key));
const deviceOf = (world, fixture) =>
  world.fake.discoveredDevices.find(
    (device) => device.external_id === deviceExternalId(world.gladys, fixture),
  );
const featureOf = (world, fixture, key) =>
  deviceOf(world, fixture).features.find(
    (feature) => feature.external_id === featureId(world.gladys, fixture, key),
  );
const lastPost = (unit) => unit.requests.filter((request) => request.method === 'POST').at(-1);

test('hub: one device per unit, keyed on its MAC, with the sensors it has', async (t) => {
  const units = await startUnits([CO2_IAQ, BASIC]);
  const world = await createWorld({ units });
  t.after(() => world.close());
  const full = deviceOf(world, CO2_IAQ);
  assert.equal(full.external_id, 'ext:test-integration:ventilation:0a1b2c3d4e5f');
  assert.equal(full.name, 'Renson Endura Delta');
  assert.equal(full.model, 'ED 330 T2/B2 L SHT IAQ CO2 W02');
  assert.equal(full.should_poll, false);
  assert.deepEqual(full.params, [
    { name: 'IP_ADDRESS', value: units[0].address },
    { name: 'FIRMWARE', value: '0.0.67' },
  ]);
  const keys = (device) => device.features.map((feature) => feature.external_id.split(':').pop());
  assert.deepEqual(keys(full), Object.values(FEATURE_KEYS));
  const basic = deviceOf(world, BASIC);
  assert.equal(basic.name, 'Renson Endura Delta (Grenier)');
  assert.ok(!keys(basic).includes(FEATURE_KEYS.CO2));
  assert.ok(!keys(basic).includes(FEATURE_KEYS.AIR_QUALITY));
  assert.deepEqual(
    featureOf(world, CO2_IAQ, FEATURE_KEYS.MODE).supported_options.map((option) => option.label),
    ['Auto (program)', 'Manual', 'Breeze', 'Holiday'],
  );
  // Nothing is published before the user adds the devices.
  assert.equal(world.fake.states.length, 0);
  assert.equal(world.fake.connectionStatus.connected, true);
});

test('hub: the readings of the real answer reach Gladys once the device is added', async (t) => {
  const world = await createdWorld(t, { units: await startUnits([CO2_IAQ, BASIC]) });
  const expected = {
    [FEATURE_KEYS.LEVEL]: 3,
    [FEATURE_KEYS.MODE]: 'auto',
    [FEATURE_KEYS.CO2]: 533,
    [FEATURE_KEYS.AIR_QUALITY]: 2496,
    [FEATURE_KEYS.INDOOR_TEMPERATURE]: 23.7,
    [FEATURE_KEYS.OUTDOOR_TEMPERATURE]: 23,
    [FEATURE_KEYS.HUMIDITY]: 66.5,
    [FEATURE_KEYS.FILTER_LIFE]: 83,
    [FEATURE_KEYS.FILTER_DAYS]: 149,
    [FEATURE_KEYS.BYPASS]: 1,
    [FEATURE_KEYS.FROST_PROTECTION]: 0,
  };
  for (const [key, value] of Object.entries(expected)) {
    assert.equal(state(world, CO2_IAQ, key), value, key);
  }
  // In Breeze, the level is the breeze level.
  assert.equal(state(world, BASIC, FEATURE_KEYS.MODE), 'breeze');
  assert.equal(state(world, BASIC, FEATURE_KEYS.LEVEL), 2);
  assert.equal(state(world, BASIC, FEATURE_KEYS.FILTER_DAYS), 5);
  assert.equal(state(world, BASIC, FEATURE_KEYS.BYPASS), 0);
  assert.equal(state(world, BASIC, FEATURE_KEYS.FROST_PROTECTION), 1);
  assert.deepEqual(
    world.fake.transports.map((entry) => entry.transport),
    ['local', 'local'],
  );

  // A second read with nothing new sends nothing.
  const count = world.fake.states.length;
  world.clock.now += 60_000;
  await world.hub.pollAll();
  assert.equal(world.fake.states.length, count);
});

test('hub: the level and the mode are written to the unit, then read back', async (t) => {
  const world = await createdWorld(t);
  const [unit] = world.units;
  const device = deviceOf(world, CO2_IAQ);
  const set = (key, value) => world.fake.setValue(device, featureOf(world, CO2_IAQ, key), value);

  assert.equal((await set(FEATURE_KEYS.LEVEL, 2)).success, true);
  assert.deepEqual(lastPost(unit), {
    method: 'POST',
    path: '/JSON/Vars/Manual%20level?index0=0&index1=0&index2=0',
    body: '{"Value":"Level2"}',
  });
  assert.equal(state(world, CO2_IAQ, FEATURE_KEYS.LEVEL), 2);
  assert.equal(state(world, CO2_IAQ, FEATURE_KEYS.MODE), 'manual');

  await set(FEATURE_KEYS.LEVEL, 0);
  assert.equal(lastPost(unit).body, '{"Value":"Holiday"}');
  assert.equal(state(world, CO2_IAQ, FEATURE_KEYS.MODE), 'holiday');
  assert.equal(state(world, CO2_IAQ, FEATURE_KEYS.LEVEL), 0);

  await set(FEATURE_KEYS.MODE, 'auto');
  assert.equal(lastPost(unit).body, '{"Value":"Off"}');
  assert.equal(state(world, CO2_IAQ, FEATURE_KEYS.MODE), 'auto');
  assert.equal(state(world, CO2_IAQ, FEATURE_KEYS.LEVEL), 3);

  // Manual keeps the level the unit runs at.
  await set(FEATURE_KEYS.MODE, 'manual');
  assert.equal(lastPost(unit).body, '{"Value":"Level3"}');

  await set(FEATURE_KEYS.MODE, 'breeze');
  assert.equal(lastPost(unit).body, '{"Value":"Breeze"}');
  assert.equal(state(world, CO2_IAQ, FEATURE_KEYS.MODE), 'breeze');

  const bad = await set(FEATURE_KEYS.LEVEL, 7);
  assert.equal(bad.success, false);
  assert.equal(bad.error.fr, 'Niveau de ventilation inconnu : choisissez 1 à 4 (0 pour vacances).');
  assert.equal((await set(FEATURE_KEYS.CO2, 1)).success, false);

  unit.status = 500;
  const refused = await set(FEATURE_KEYS.LEVEL, 1);
  assert.equal(refused.success, false);
  assert.equal(refused.error.fr, "L'unité Renson a refusé la commande.");
});

test('scene action boost: the unit timer, the end time as output, errors in red', async (t) => {
  const world = await createdWorld(t);
  const [unit] = world.units;
  const device = deviceExternalId(world.gladys, CO2_IAQ);

  const ack = await world.fake.sceneAction('boost', { device, level: '4', minutes: 30 });
  assert.equal(ack.success, true, JSON.stringify(ack.error));
  assert.deepEqual(ack.data.outputs, { until: new Date(START + 30 * 60_000).toISOString() });
  assert.equal(lastPost(unit).path, '/JSON/Vars/Ventilation%20timer?index0=0&index1=0&index2=0');
  assert.equal(lastPost(unit).body, '{"Value":"30 min Level4"}');
  assert.deepEqual(world.hub.records.values().next().value.readings.timer, {
    minutes: 30,
    level: 4,
  });

  const badLevel = await world.fake.sceneAction('boost', { device, level: '9', minutes: 30 });
  assert.equal(badLevel.success, false);
  assert.match(badLevel.error.fr, /Niveau de ventilation inconnu/);
  const badMinutes = await world.fake.sceneAction('boost', { device, level: '2', minutes: 2 });
  assert.equal(badMinutes.success, false);
  assert.match(badMinutes.error.fr, /5 à 720 minutes/);
  const unknown = await world.fake.sceneAction('boost', {
    device: 'ext:test-integration:ventilation:ffffffffffff',
    level: '2',
    minutes: 30,
  });
  assert.equal(unknown.success, false);
  assert.match(unknown.error.fr, /inconnue/);

  unit.down = true;
  const down = await world.fake.sceneAction('boost', { device, level: '3', minutes: 15 });
  assert.equal(down.success, false);
  assert.equal(
    down.error.fr,
    "L'unité Renson ne répond pas. Vérifiez qu'elle est allumée et sur le réseau.",
  );
});

test('scene action reset_filter: days left back to the filter interval', async (t) => {
  const world = await createdWorld(t);
  const [unit] = world.units;
  const device = deviceExternalId(world.gladys, CO2_IAQ);
  const ack = await world.fake.sceneAction('reset_filter', { device });
  assert.equal(ack.success, true, JSON.stringify(ack.error));
  assert.deepEqual(ack.data.outputs, { days: 180 });
  assert.equal(
    lastPost(unit).path,
    '/JSON/Vars/Filter%20remaining%20time?index0=0&index1=0&index2=0',
  );
  assert.equal(lastPost(unit).body, '{"Value":"180"}');
  assert.equal(state(world, CO2_IAQ, FEATURE_KEYS.FILTER_DAYS), 180);
  assert.equal(state(world, CO2_IAQ, FEATURE_KEYS.FILTER_LIFE), 100);

  const missing = await world.fake.sceneAction('reset_filter', {});
  assert.equal(missing.success, false);
  assert.equal(missing.error.fr, 'Choisissez une unité Renson.');
});

test('action check: a report of the addresses, an error when none answers', async (t) => {
  const units = await startUnits([CO2_IAQ]);
  const world = await createdWorld(t, {
    units,
    config: { hosts: `${units[0].address}, 127.0.0.1:1, 300.1.1.1` },
  });
  const ok = await world.fake.action('check', {});
  assert.equal(ok.success, true);
  assert.match(
    ok.data.message.en,
    /^2 address\(es\), 1 answering: Renson Endura Delta 127\.0\.0\.1:\d+, 127\.0\.0\.1:1 \(not answering\)\. Ignored addresses: 300\.1\.1\.1\.$/,
  );
  assert.match(ok.data.message.fr, /2 adresse\(s\), 1 répondent/);

  units[0].down = true;
  const failed = await world.fake.action('check', {});
  assert.equal(failed.success, false);
  assert.match(failed.error.fr, /Aucune unité Renson ne répond/);

  const empty = await createWorld({ units: [], config: { hosts: '' } });
  t.after(() => empty.close());
  assert.equal(empty.fake.connectionStatus.connected, false);
  assert.match(empty.fake.connectionStatus.message.fr, /Saisissez l'adresse IP/);
  const none = await empty.fake.action('check', {});
  assert.equal(none.success, false);
  assert.equal(none.error.fr, 'Aucune adresse IP dans la configuration.');
});

test('hub: a unit lost twice in a row is unreachable, and comes back', async (t) => {
  const world = await createdWorld(t);
  const [unit] = world.units;
  unit.down = true;
  world.clock.now += 60_000;
  await world.hub.pollAll();
  assert.equal(world.fake.transports.at(-1).transport, 'local', 'one miss is not a loss');
  world.clock.now += 60_000;
  await world.hub.pollAll();
  assert.equal(world.fake.transports.at(-1).transport, 'unreachable');
  assert.equal(world.fake.connectionStatus.connected, false);
  assert.match(world.fake.connectionStatus.message.en, /No Renson unit answers/);

  unit.down = false;
  world.clock.now += 60_000;
  await world.hub.pollAll();
  assert.equal(world.fake.transports.at(-1).transport, 'local');
  assert.equal(world.fake.connectionStatus.connected, true);
});

test('trigger filter_due: once when the filter reaches the warning, again after a reset', async (t) => {
  const world = await createdWorld(t, { units: await startUnits([BASIC]) });
  const [unit] = world.units;
  const device = deviceExternalId(world.gladys, BASIC);
  await world.hub.idle();
  const filterEvents = () => world.fake.sceneEvents.filter((event) => event.key === 'filter_due');
  assert.deepEqual(filterEvents(), [
    {
      key: 'filter_due',
      data: {
        device,
        days_left: 5,
        message: 'Renson Endura Delta (Grenier): filter to replace in 5 days',
      },
    },
  ]);
  world.clock.now += 60_000;
  await world.hub.pollAll();
  await world.hub.idle();
  assert.equal(filterEvents().length, 1, 'not again at each read');

  await world.fake.sceneAction('reset_filter', { device });
  unit.set('Filter remaining time', '3');
  world.clock.now += 60_000;
  await world.hub.pollAll();
  await world.hub.idle();
  assert.equal(filterEvents().length, 2);
  assert.equal(filterEvents()[1].data.days_left, 3);
});

test('trigger co2_high: on the way up across the threshold, armed again 100 ppm under', async (t) => {
  const world = await createdWorld(t, { config: { co2_threshold: '1000', language: 'fr' } });
  const [unit] = world.units;
  const co2Events = () => world.fake.sceneEvents.filter((event) => event.key === 'co2_high');
  const read = async (ppm) => {
    unit.set('CO2', ppm);
    world.clock.now += 60_000;
    await world.hub.pollAll();
    await world.hub.idle();
  };
  await read('1080');
  assert.equal(co2Events().length, 1);
  assert.deepEqual(co2Events()[0].data, {
    device: deviceExternalId(world.gladys, CO2_IAQ),
    co2: 1080,
    threshold: 1000,
    message: 'Renson Endura Delta : CO2 à 1080 ppm',
  });
  await read('1200');
  await read('950');
  assert.equal(co2Events().length, 1, 'not re-armed above threshold - 100');
  await read('1010');
  assert.equal(co2Events().length, 1);
  await read('850');
  await read('1100');
  assert.equal(co2Events().length, 2);
});

test('trigger co2_high: a level already high when the integration starts does not fire', async (t) => {
  const [unit] = await startUnits([CO2_IAQ]);
  unit.set('CO2', '1800');
  const world = await createdWorld(t, { units: [unit] });
  await world.hub.idle();
  assert.deepEqual(
    world.fake.sceneEvents.filter((event) => event.key === 'co2_high'),
    [],
  );
});

test('hub: the container reads the added units by itself, without onPoll', async (t) => {
  const units = await startUnits([CO2_IAQ, BASIC]);
  const world = await createWorld({ units });
  t.after(() => world.close());
  // Only the CO2 unit is added in Gladys.
  await world.fake.deviceCreated(deviceOf(world, CO2_IAQ));
  const reads = (unit) => unit.requests.filter((request) => request.method === 'GET').length;
  const before = units.map(reads);

  world.clock.now += 10_000; // less than half the 30 s period
  await world.hub.pollAll();
  assert.deepEqual(units.map(reads), before);

  unit0Co2(units[0], '700');
  world.clock.now += 20_000;
  await world.hub.pollAll();
  assert.deepEqual(units.map(reads), [before[0] + 1, before[1]], 'the unit not added waits');
  assert.equal(state(world, CO2_IAQ, FEATURE_KEYS.CO2), 700);

  world.clock.now += 5 * 60_000;
  await world.hub.pollAll();
  assert.equal(reads(units[1]), before[1] + 1);
});

function unit0Co2(unit, value) {
  unit.set('CO2', value);
}

test('hub: a restart publishes the known units at once, and does not fire again', async (t) => {
  const units = await startUnits([BASIC]);
  const first = await createWorld({ units });
  await createAll(first);
  await first.hub.idle();
  const created = first.fake.devices;
  await first.app.stop();
  assert.equal(first.fake.sceneEvents.length, 1);

  units[0].down = true;
  const second = await createWorld({ units, created, dataDir: first.dataDir });
  t.after(() => second.close());
  assert.equal(second.fake.discoveredDevices.length, 1);
  assert.equal(second.fake.discoveredDevices[0].name, 'Renson Endura Delta (Grenier)');
  assert.equal(second.fake.transports.at(-1).transport, 'unreachable');
  units[0].down = false;
  second.clock.now += 60_000;
  await second.hub.pollAll();
  await second.hub.idle();
  assert.equal(second.fake.sceneEvents.length, 0, 'the filter alert was already fired');
  assert.equal(second.fake.lastState(featureId(second.gladys, BASIC, FEATURE_KEYS.FILTER_DAYS)), 5);
});

test('hub: a Gladys reconnection publishes everything again', async (t) => {
  const world = await createdWorld(t);
  const count = world.fake.states.length;
  await world.gladys.disconnect();
  await world.gladys.connect();
  await world.hub.idle();
  assert.ok(world.fake.states.length >= count + 11, 'every state sent again');
});

test('hub: a read started before a command never publishes the old state after it', async (t) => {
  const world = await createdWorld(t);
  const [unit] = world.units;
  const device = deviceOf(world, CO2_IAQ);
  unit.readDelayMs = 150;
  world.clock.now += 60_000;
  const poll = world.hub.pollAll();
  const command = world.fake.setValue(device, featureOf(world, CO2_IAQ, FEATURE_KEYS.LEVEL), 4);
  await Promise.all([poll, command]);
  assert.equal(state(world, CO2_IAQ, FEATURE_KEYS.LEVEL), 4);
  assert.equal(state(world, CO2_IAQ, FEATURE_KEYS.MODE), 'manual');
});

test('hub: a failed start (Gladys refusing) still reads the units, and is tried again', async (t) => {
  const world = await createWorld({ connect: false, timers: true });
  t.after(() => world.close());
  let refuse = true;
  const original = world.gladys.publishDiscoveredDevices.bind(world.gladys);
  t.mock.method(world.gladys, 'publishDiscoveredDevices', async (devices) => {
    if (refuse) {
      throw new Error('Gladys is restarting');
    }
    return original(devices);
  });
  await world.gladys.connect();
  await world.app.ready;
  assert.notEqual(world.hub.pollTimer, null, 'the reading timer runs');
  refuse = false;
  await world.gladys.disconnect();
  await world.gladys.connect();
  await world.hub.idle();
  assert.equal(world.fake.discoveredDevices.length, 1, 'the start was tried again');
});

test('hub: a unit moved to a new address is not lost with the old one', async (t) => {
  const [unit] = await startUnits([CO2_IAQ]);
  const world = await createdWorld(t, { units: [unit] });
  // DHCP: the unit now answers at another port, the old address stays configured.
  const moved = await new FakeRenson(CO2_IAQ).start();
  t.after(() => moved.close());
  unit.down = true;
  await world.fake.configUpdated({
    ...world.fake.config,
    hosts: `${unit.address}, ${moved.address}`,
  });
  for (let i = 0; i < 3; i += 1) {
    world.clock.now += 60_000;
    await world.hub.pollAll();
  }
  assert.equal(world.fake.transports.at(-1).transport, 'local');
  assert.equal(world.fake.connectionStatus.connected, true);
  assert.equal(world.fake.discoveredDevices.length, 1);
  assert.deepEqual(world.fake.discoveredDevices[0].params[0], {
    name: 'IP_ADDRESS',
    value: moved.address,
  });
});

test('hub: the same unit configured twice is read once, without republishing', async (t) => {
  const [unit] = await startUnits([CO2_IAQ]);
  const world = await createdWorld(t, {
    units: [unit],
    config: { hosts: `${unit.address}, localhost:${unit.port}` },
  });
  const publications = world.fake.requests.filter((r) => r.path === '/discovered_device').length;
  for (let i = 0; i < 3; i += 1) {
    world.clock.now += 60_000;
    await world.hub.pollAll();
  }
  assert.equal(
    world.fake.requests.filter((r) => r.path === '/discovered_device').length,
    publications,
  );
  assert.equal(world.fake.discoveredDevices.length, 1);
});

test('trigger filter_due: changing the warning does not fire again for the same filter', async (t) => {
  const [unit] = await startUnits([BASIC]);
  unit.set('Filter remaining time', '10');
  const world = await createdWorld(t, { units: [unit], config: { filter_warning_days: '14' } });
  await world.hub.idle();
  await world.fake.configUpdated({ ...world.fake.config, filter_warning_days: '7' });
  await world.fake.configUpdated({ ...world.fake.config, filter_warning_days: '30' });
  await world.hub.idle();
  assert.equal(world.fake.sceneEvents.filter((e) => e.key === 'filter_due').length, 1);
});

test('hub: an address not read yet does not keep a unit that answers elsewhere', async (t) => {
  const [first] = await startUnits([CO2_IAQ]);
  const before = await createWorld({ units: [first] });
  await createAll(before);
  const created = before.fake.devices;
  await before.app.stop();
  // After a restart, the old address is slow and the same unit answers at a new one.
  first.readDelayMs = 200;
  const [second] = await startUnits([CO2_IAQ]);
  const world = await createWorld({
    units: [first, second],
    created,
    dataDir: before.dataDir,
  });
  t.after(() => world.close());
  assert.equal(world.fake.discoveredDevices.length, 1);
  assert.deepEqual(world.fake.discoveredDevices[0].params[0], {
    name: 'IP_ADDRESS',
    value: second.address,
  });
});
