// -----------------------------------------------------------------------------
// The `ventilation` widget: valid content within the core budget, tiles bound
// to features the device really has, the active mode marked by its icon, the
// optional buttons hidden by their settings, and the buttons' effect.
// -----------------------------------------------------------------------------

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { validateWidgetContent } from '@gladysassistant/integration-sdk';
import { ACTIONS } from '../src/widgets.js';
import { FIXTURES, createAll, createWorld, deviceExternalId, startUnits } from './helpers/world.js';

async function createdWorld(t, fixtures = [FIXTURES.CO2_IAQ]) {
  const world = await createWorld({ units: await startUnits(fixtures) });
  t.after(() => world.close());
  await createAll(world);
  return world;
}

const content = async (world, settings, language = 'en') => {
  const ack = await world.fake.widgetGet('ventilation', { settings, language });
  assert.equal(ack.success, true, JSON.stringify(ack.error));
  return ack.data.content;
};

function checkBudget(data) {
  assert.deepEqual(validateWidgetContent(data), []);
  const count = (types) => data.components.filter((c) => types.includes(c.type)).length;
  assert.ok(data.components.length <= 8);
  assert.ok(count(['text']) <= 2);
  assert.ok(count(['value', 'gauge']) <= 6);
  assert.ok(count(['status']) <= 1);
  assert.ok(count(['button']) <= 4);
  const keys = data.components.filter((c) => c.action).map((c) => c.action.key);
  assert.equal(new Set(keys).size, keys.length, 'button action keys are unique');
}

test('widget: the unit at a glance, tiles on existing features', async (t) => {
  const world = await createdWorld(t, [FIXTURES.CO2_IAQ, FIXTURES.BASIC]);
  for (const fixture of Object.values(FIXTURES)) {
    const device = deviceExternalId(world.gladys, fixture);
    const features = new Set(
      world.fake.discoveredDevices
        .find((d) => d.external_id === device)
        .features.map((f) => f.external_id),
    );
    for (const language of ['en', 'fr', 'de', 'es']) {
      const data = await content(
        world,
        { device, buttons: ['program', 'breeze', 'boost', 'filter_reset'] },
        language,
      );
      checkBudget(data);
      for (const tile of data.components.filter((c) => c.device_feature)) {
        assert.ok(features.has(tile.device_feature), tile.device_feature);
      }
    }
  }
  const data = await content(
    world,
    { device: deviceExternalId(world.gladys, FIXTURES.CO2_IAQ) },
    'fr',
  );
  const status = data.components.find((c) => c.type === 'status').items;
  assert.deepEqual(
    status.map((item) => [item.label, item.value]),
    [
      ['Mode de ventilation', 'Auto (programme)'],
      ['Niveau de ventilation', 'Niveau 3'],
      ['Filtre', '149 jours'],
      ['Bypass', 'Ouvert'],
    ],
  );
  const buttons = data.components.filter((c) => c.type === 'button');
  assert.deepEqual(
    buttons.map((b) => [b.label, b.icon, b.style]),
    [
      ['Programme', 'check-circle', 'secondary'],
      ['Breeze', 'sunset', 'secondary'],
      ['Boost 30 min', 'zap', 'secondary'],
    ],
  );
  const basic = await content(world, { device: deviceExternalId(world.gladys, FIXTURES.BASIC) });
  const filter = basic.components
    .find((c) => c.type === 'status')
    .items.find((i) => i.label === 'Filter');
  assert.equal(filter.color, 'warning');
});

test('widget: the settings choose the buttons and hide the blocks, a missing unit is said', async (t) => {
  const world = await createdWorld(t);
  const device = deviceExternalId(world.gladys, FIXTURES.CO2_IAQ);
  const none = await content(world, { device, buttons: [] });
  assert.equal(none.components.filter((c) => c.type === 'button').length, 0);
  assert.equal(none.components.filter((c) => c.type === 'value').length, 4, 'room for every tile');
  const reset = await content(world, { device, buttons: ['filter_reset'] });
  assert.deepEqual(
    reset.components.filter((c) => c.type === 'button').map((c) => c.action),
    [{ key: ACTIONS.RESET_FILTER, confirm: true }],
  );
  const bare = await content(world, { device, show_tiles: false, show_status: false });
  assert.deepEqual(
    bare.components.map((c) => c.type),
    ['text', 'button', 'button', 'button'],
  );
  const pick = await content(world, {}, 'de');
  assert.match(pick.components[0].text, /Wähle in den Einstellungen/);
  const unknown = await content(
    world,
    { device: 'ext:test-integration:ventilation:ffffffffffff' },
    'fr',
  );
  assert.match(unknown.components[0].text, /inconnue/);
});

test('widget: the buttons drive the unit, failures in red', async (t) => {
  const world = await createdWorld(t);
  const [unit] = world.units;
  const device = deviceExternalId(world.gladys, FIXTURES.CO2_IAQ);
  const tap = (key, settings = {}) =>
    world.fake.widgetAction('ventilation', key, {}, { settings: { device, ...settings } });

  let ack = await tap(ACTIONS.BREEZE);
  assert.equal(ack.success, true);
  assert.equal(unit.get('Manual level'), 'Breeze');
  ack = await tap(ACTIONS.AUTO);
  assert.equal(ack.success, true);
  assert.equal(unit.get('Manual level'), 'Off');
  ack = await tap(ACTIONS.BOOST, { boost_minutes: '15' });
  assert.match(ack.data.message.fr, /Niveau 4 pendant 15 min/);
  assert.equal(unit.get('Ventilation timer'), '15 min Level4');
  const data = await content(world, { device });
  assert.ok(
    data.components.some(
      (c) => c.type === 'button' && c.icon === 'check-circle' && /Boost/.test(c.label),
    ),
  );
  ack = await tap(ACTIONS.RESET_FILTER);
  assert.equal(ack.success, true);
  assert.equal(unit.get('Filter remaining time'), '180');

  unit.down = true;
  ack = await tap(ACTIONS.AUTO);
  assert.equal(ack.success, false);
  assert.match(ack.error.fr, /ne répond pas/);
  ack = await world.fake.widgetAction('ventilation', ACTIONS.AUTO, {}, { settings: {} });
  assert.equal(ack.success, false);
  assert.match(ack.error.es, /Elija una unidad Renson/);
});

test('widget: a boost started here stops showing at its end, even if the unit keeps its timer text', async (t) => {
  const world = await createdWorld(t);
  const device = deviceExternalId(world.gladys, FIXTURES.CO2_IAQ);
  await world.fake.sceneAction('boost', { device, level: '4', minutes: 15 });
  const boostIcon = async () =>
    (await content(world, { device })).components.find((c) => /Boost/.test(c.label ?? '')).icon;
  assert.equal(await boostIcon(), 'check-circle');
  world.clock.now += 16 * 60_000;
  await world.hub.pollAll();
  assert.equal(world.units[0].get('Ventilation timer'), '15 min Level4', 'the fake keeps the text');
  assert.equal(await boostIcon(), 'zap');
});

test('widget: "not answering" comes first in the caption, which fits 80 characters', async (t) => {
  const world = await createdWorld(t);
  const device = deviceExternalId(world.gladys, FIXTURES.CO2_IAQ);
  const created = world.fake.devices.find((d) => d.external_id === device);
  await world.fake.deviceUpdated({
    ...created,
    name: 'Ventilation double flux du grenier au-dessus du garage',
  });
  world.units[0].down = true;
  for (let i = 0; i < 2; i += 1) {
    world.clock.now += 60_000;
    await world.hub.pollAll();
  }
  const caption = (await content(world, { device }, 'fr')).components[0].text;
  assert.ok(caption.startsWith('ne répond pas · Ventilation double flux'), caption);
  assert.ok(caption.length <= 80);
});

test('widget: after a boost from Gladys, a later timer from the Renson app shows again', async (t) => {
  const world = await createdWorld(t);
  const [unit] = world.units;
  const device = deviceExternalId(world.gladys, FIXTURES.CO2_IAQ);
  await world.fake.sceneAction('boost', { device, level: '4', minutes: 15 });
  const timerRow = async () =>
    (await content(world, { device })).components
      .find((c) => c.type === 'status')
      .items.find((i) => i.icon === 'clock');
  world.clock.now += 16 * 60_000;
  unit.set('Ventilation timer', '0 min Level4');
  await world.hub.pollAll();
  assert.equal(await timerRow(), undefined);
  // The app starts its own timer: the end of the Gladys boost no longer hides it.
  unit.set('Ventilation timer', '20 min Level2');
  world.clock.now += 60_000;
  await world.hub.pollAll();
  assert.equal((await timerRow()).value, 'Level 2 · 20 min');
});
