// -----------------------------------------------------------------------------
// The Renson hub: one HTTP client per configured address, one record per unit
// (keyed on its MAC address), the reads, the states sent to Gladys, the
// commands, and the two scene triggers (filter to replace, CO2 too high).
//
// The container reads the units by its own timer (devices published with
// should_poll: false, see Gladys#3198); app.js keeps an onPoll fallback.
// -----------------------------------------------------------------------------

import { GladysApiError, createLogger } from '@gladysassistant/integration-sdk';
import { addressOf } from './config.js';
import { buildDevice, deviceIds, deviceName, deviceValues, FEATURE_KEYS } from './devices.js';
import { ProblemLog } from './problems.js';
import { RensonClient, RensonError } from './renson/client.js';
import { FIELDS, LEVELS, MANUAL, MODES, describeUnit, macId, readingsOf } from './renson/unit.js';
import { ActionFailure, CONNECTION_TEXT, ERRORS, triggerText } from './texts.js';

const logger = createLogger({ name: 'renson' });

export const WIDGET_KEY = 'ventilation';
export const TRIGGERS = { FILTER: 'filter_due', CO2: 'co2_high' };
export const BOOST_MINUTES = { min: 5, max: 720, default: 30 };

export const HUB_TIMINGS = {
  // Reads in a row without answer before a unit is "unreachable".
  unreachableAfter: 2,
  // Unchanged values are sent again this often, so Gladys never shows them
  // as stale ("no recent value" comes after 48 h).
  heartbeatMs: 6 * 3600_000,
  // A unit not added in Gladys is read this often only (for the Discovery tab).
  idleReadMs: 5 * 60_000,
  // HTTP timeout of one request to a unit.
  requestTimeoutMs: 8000,
};

// The CO2 trigger is armed again once the level is this far under the threshold.
export const CO2_HYSTERESIS = 100;

/** Gladys refused a call or did not answer: a passing condition, not a bug. */
const isGladysFailure = (err) =>
  err instanceof GladysApiError ||
  err?.name === 'TimeoutError' ||
  err?.name === 'AbortError' ||
  (err instanceof TypeError && err.message === 'fetch failed');

const sameValue = (a, b) => JSON.stringify(a) === JSON.stringify(b);

// What the widget shows besides the live tiles.
const widgetSignature = (record) =>
  JSON.stringify([
    record.reachable,
    record.readings?.level,
    record.readings?.mode,
    record.readings?.timer,
    record.readings?.filterDays,
    record.readings?.bypass,
  ]);

export class RensonHub {
  /**
   * @param {object} options
   * @param {object} options.gladys GladysIntegration (or the SDK's fake)
   * @param {object} options.store persistence (src/store.js)
   * @param {boolean} [options.timers] periodic timers (off in tests)
   * @param {object} [options.timings] HUB_TIMINGS overrides
   * @param {() => number} [options.now] the clock
   * @param {typeof fetch} [options.fetch]
   */
  constructor({ gladys, store, timers = true, timings, now = () => Date.now(), fetch }) {
    this.gladys = gladys;
    this.store = store;
    this.timersEnabled = timers;
    this.timings = { ...HUB_TIMINGS, ...timings };
    this.now = now;
    this.fetch = fetch;
    this.config = null;
    /** @type {Map<string, object>} units, by MAC id */
    this.records = new Map();
    /** @type {Map<string, object>} one link per configured address */
    this.links = new Map();
    this.pending = new Set();
    this.pollTimer = null;
    this.polling = null;
    this.stopped = false;
    this.problems = new ProblemLog(logger);
  }

  // --- Lifecycle -------------------------------------------------------------

  async start(config) {
    this.config = config;
    await this.restore();
    this.syncLinks();
    // First: a Gladys refusing a call below must not leave the units unread.
    this.startTimers();
    await this.readAll();
    this.pruneRecords();
    await this.save();
    await this.publishDevices();
    await this.publishAllStates();
    await this.publishTransports();
    await this.publishConnectionStatus();
    this.requestWidgetRefresh();
    logger.info(
      `Started: ${config.hosts.length} address(es), ${this.reachableCount()} unit(s) answering`,
    );
  }

  /** Gladys came back (restart, network): it may have lost what was published. */
  async resync(config) {
    this.config = config;
    if (!this.pollTimer) {
      this.startTimers();
    }
    this.gladys.forgetPublishedStates();
    for (const record of this.records.values()) {
      record.published = {};
    }
    await this.publishDevices();
    await this.publishAllStates();
    await this.publishTransports();
    await this.publishConnectionStatus();
    this.gladysRecovered();
    this.requestWidgetRefresh();
  }

  async reconfigure(config) {
    const previous = this.config;
    this.config = config;
    this.syncLinks();
    await this.readAll();
    this.pruneRecords();
    await this.save();
    if (previous?.pollSeconds !== config.pollSeconds || !this.pollTimer) {
      this.startTimers();
    }
    // New units, or names in another language for the Discovery list.
    await this.publishDevices();
    await this.publishAllStates();
    await this.publishTransports();
    await this.publishConnectionStatus();
    this.requestWidgetRefresh();
  }

  startTimers() {
    if (!this.timersEnabled || this.stopped) {
      return;
    }
    clearInterval(this.pollTimer);
    this.pollTimer = setInterval(() => this.track(this.pollAll()), this.config.pollSeconds * 1000);
  }

  async stop() {
    this.stopped = true;
    clearInterval(this.pollTimer);
    await this.idle();
    await this.store.flush();
  }

  /** Keep track of background work, so the tests (and stop) can wait for it. */
  track(promise) {
    const tracked = Promise.resolve(promise)
      .catch((err) => this.backgroundFailed(err))
      .finally(() => this.pending.delete(tracked));
    this.pending.add(tracked);
    return tracked;
  }

  backgroundFailed(err) {
    if (isGladysFailure(err)) {
      this.problems.fail('gladys', `Gladys does not take the Renson updates: ${err.message}`);
    } else {
      this.problems.fail(`bug:${err?.message}`, 'Background task failed', 'error', err);
    }
  }

  gladysRecovered() {
    this.problems.recover('gladys', 'Gladys takes the Renson updates again');
  }

  async idle() {
    while (this.pending.size > 0) {
      await Promise.all([...this.pending]);
    }
  }

  // --- Persistence -----------------------------------------------------------

  async restore() {
    const data = await this.store.load();
    for (const [id, saved] of Object.entries(data.units ?? {})) {
      if (!/^[0-9a-f]{12}$/.test(id) || typeof saved?.address !== 'string') {
        continue;
      }
      const record = this.createRecord(id, saved.address);
      record.deviceType = typeof saved.deviceType === 'string' ? saved.deviceType : null;
      record.name = typeof saved.name === 'string' ? saved.name : null;
      record.firmware = typeof saved.firmware === 'string' ? saved.firmware : null;
      record.caps = { co2: saved.caps?.co2 === true, iaq: saved.caps?.iaq === true };
      record.filterAlertDays = Number.isFinite(saved.filterAlertDays)
        ? saved.filterAlertDays
        : null;
    }
  }

  save() {
    const units = {};
    for (const record of this.records.values()) {
      units[record.id] = {
        address: record.address,
        deviceType: record.deviceType,
        name: record.name,
        firmware: record.firmware,
        caps: record.caps,
        filterAlertDays: record.filterAlertDays,
      };
    }
    return this.store.save({ units });
  }

  // --- Units and links ---------------------------------------------------------

  createRecord(id, address) {
    const record = {
      id,
      address,
      deviceType: null,
      name: null,
      firmware: null,
      caps: { co2: true, iaq: true },
      readings: null,
      reachable: null,
      published: {},
      // Days left when the filter trigger fired (null: armed). It fires again
      // only once the days left go above that (the counter was reset).
      filterAlertDays: null,
      // End of a boost started here (the unit may keep its timer text).
      boostUntil: null,
      boostTimer: null,
      // null until the first CO2 reading: a level already high at start does
      // not fire (no transition seen).
      co2High: null,
    };
    this.records.set(id, record);
    return record;
  }

  /** One link per configured address; links of removed addresses go. */
  syncLinks() {
    const wanted = new Map(this.config.hosts.map((host) => [addressOf(host), host]));
    for (const key of [...this.links.keys()]) {
      if (!wanted.has(key)) {
        this.links.delete(key);
      }
    }
    for (const [key, host] of wanted) {
      if (!this.links.has(key)) {
        this.links.set(key, {
          address: key,
          client: new RensonClient(host, {
            fetch: this.fetch,
            timeoutMs: this.timings.requestTimeoutMs,
          }),
          values: new Map(),
          queue: Promise.resolve(),
          duplicate: false,
          unitId: [...this.records.values()].find((record) => record.address === key)?.id ?? null,
          failures: 0,
          lastRead: 0,
          // True once a read of this address succeeded, false after a failure.
          lastOk: false,
        });
      }
    }
  }

  /** Units whose address left the configuration are no longer published. */
  pruneRecords() {
    for (const record of [...this.records.values()]) {
      if (!this.links.has(record.address)) {
        this.records.delete(record.id);
      }
    }
  }

  linkOf(record) {
    const link = this.links.get(record.address);
    return link?.unitId === record.id ? link : null;
  }

  resolveDevice(externalId) {
    if (typeof externalId !== 'string') {
      return null;
    }
    for (const record of this.records.values()) {
      if (deviceIds(this.gladys, record.id).device === externalId) {
        return record;
      }
    }
    return null;
  }

  /** The record of a device external id, or an ActionFailure. */
  require(externalId) {
    if (!externalId) {
      throw new ActionFailure(ERRORS.noDevice);
    }
    const record = this.resolveDevice(externalId);
    if (!record) {
      throw new ActionFailure(ERRORS.unknownDevice);
    }
    return record;
  }

  isCreated(record) {
    const external = deviceIds(this.gladys, record.id).device;
    return (this.gladys.devices ?? []).some((device) => device.external_id === external);
  }

  /** The name given in Gladys, else the name of the unit. */
  label(record) {
    const external = deviceIds(this.gladys, record.id).device;
    const created = (this.gladys.devices ?? []).find((device) => device.external_id === external);
    return created?.name || deviceName(record);
  }

  reachableCount() {
    return [...this.records.values()].filter((record) => record.reachable === true).length;
  }

  async publishDevices() {
    const devices = [...this.records.values()]
      .filter((record) => record.readings || record.deviceType)
      .map((record) => buildDevice(this.gladys, record, this.config.language));
    await this.gladys.publishDiscoveredDevices(devices);
  }

  // --- Reads ---------------------------------------------------------------------

  async readAll() {
    await Promise.all([...this.links.values()].map((link) => this.refresh(link)));
  }

  /** The timer: units added in Gladys every period, the others now and then. */
  pollAll() {
    if (this.polling) {
      return this.polling;
    }
    this.polling = (async () => {
      const now = this.now();
      const links = [...this.links.values()].filter((link) => {
        const record = link.unitId ? this.records.get(link.unitId) : null;
        if (record && this.isCreated(record)) {
          // Skip a unit read less than half a period ago (a command, onPoll).
          return now - link.lastRead >= (this.config.pollSeconds * 1000) / 2;
        }
        return now - link.lastRead >= this.timings.idleReadMs;
      });
      await Promise.all(links.map((link) => this.refresh(link)));
    })().finally(() => {
      this.polling = null;
    });
    return this.polling;
  }

  /**
   * Run `fn` alone on a link: reads and commands of one unit never overlap,
   * so a read started before a command cannot publish the old state after it.
   */
  exclusive(link, fn) {
    const run = link.queue.then(fn);
    link.queue = run.catch(() => {});
    return run;
  }

  /** Read one address, publish what changed. Never rejects on a unit failure. */
  refresh(link) {
    return this.exclusive(link, () => this.read(link));
  }

  async read(link) {
    link.lastRead = this.now();
    let values;
    try {
      values = await link.client.readAll();
    } catch (err) {
      if (!(err instanceof RensonError)) {
        throw err;
      }
      await this.linkFailed(link, err);
      return null;
    }
    // Another unit at this address: forget the values of the previous one.
    const incoming = macId(values.get(FIELDS.MAC));
    if (incoming && link.unitId && incoming !== link.unitId) {
      link.values.clear();
    }
    // ModifiedItems may only carry what changed: keep the values seen before.
    for (const [name, value] of values) {
      link.values.set(name, value);
    }
    const unit = describeUnit(link.values);
    // A unit without a MAC address in its answer is keyed on its address.
    const id = unit.id ?? addressId(link.address);
    let record = this.records.get(id);
    // The same unit configured twice (IP and name): the first address that
    // answered keeps it, this one is ignored.
    const owner = record ? this.links.get(record.address) : null;
    if (owner && owner !== link && owner.unitId === id && owner.lastOk && owner.failures === 0) {
      link.failures = 0;
      link.duplicate = true;
      logger.debug(`${link.address} is ${owner.address} again: ignored`);
      return null;
    }
    link.duplicate = false;
    if (owner && owner !== link && owner.unitId === id) {
      // The unit moved (DHCP) and its old address does not answer.
      owner.unitId = null;
    }
    let structureChanged = false;
    if (!record) {
      record = this.createRecord(id, link.address);
      structureChanged = true;
    }
    if (link.unitId && link.unitId !== id) {
      // Another unit now answers at this address.
      this.records.delete(link.unitId);
      structureChanged = true;
    }
    link.unitId = id;
    if (
      record.address !== link.address ||
      record.deviceType !== unit.deviceType ||
      record.name !== unit.name ||
      record.firmware !== unit.firmware ||
      !sameValue(record.caps, unit.caps)
    ) {
      structureChanged = true;
    }
    Object.assign(record, {
      address: link.address,
      deviceType: unit.deviceType,
      name: unit.name,
      firmware: unit.firmware,
      caps: unit.caps,
    });
    const before = widgetSignature(record);
    record.readings = readingsOf(link.values);
    link.failures = 0;
    link.lastOk = true;
    if (
      record.boostTimer &&
      (!record.readings.timer ||
        record.readings.timer.level !== record.boostTimer.level ||
        record.readings.timer.minutes > record.boostTimer.minutes)
    ) {
      // The boost written here is over, or another timer replaced it.
      record.boostUntil = null;
      record.boostTimer = null;
    }
    const back = record.reachable !== true;
    record.reachable = true;
    if (this.problems.recover(`unit:${link.address}`, `${this.label(record)} answers again`)) {
      logger.debug(`${link.address} recovered`);
    }
    if (structureChanged) {
      await this.save();
    }
    // A Gladys that does not take the updates must not fail the read (nor
    // the command that asked for it): said once, sent again at the next read.
    try {
      if (structureChanged) {
        await this.publishDevices();
      }
      if (back) {
        await this.publishTransports([record]);
        await this.publishConnectionStatus();
      }
      await this.publishStates(record);
      await this.checkTriggers(record);
      this.gladysRecovered();
    } catch (err) {
      this.backgroundFailed(err);
    }
    if (back || widgetSignature(record) !== before) {
      this.requestWidgetRefresh();
    }
    return record;
  }

  async linkFailed(link, err) {
    link.failures += 1;
    link.lastOk = false;
    const owned = link.unitId ? this.records.get(link.unitId) : null;
    // A unit now read at another address is not lost with this one.
    const record = owned && this.linkOf(owned) === link ? owned : null;
    logger.debug(`${link.address}: ${err.message}`);
    if (link.failures < this.timings.unreachableAfter && record?.reachable === true) {
      return;
    }
    this.problems.fail(`unit:${link.address}`, `Renson unit at ${link.address}: ${err.message}`);
    if (record && record.reachable !== false) {
      record.reachable = false;
      try {
        await this.publishTransports([record]);
        await this.publishConnectionStatus();
      } catch (error) {
        this.backgroundFailed(error);
      }
      this.requestWidgetRefresh();
    }
  }

  // --- States ----------------------------------------------------------------------

  /** Publish what changed for one unit, if the user created it. */
  async publishStates(record) {
    if (!record.readings || !this.isCreated(record)) {
      return;
    }
    const ids = deviceIds(this.gladys, record.id);
    const values = deviceValues(record.caps, record.readings);
    const states = Object.entries(values).map(([key, value]) =>
      typeof value === 'object'
        ? { device_feature_external_id: ids.feature(key), text: value.text }
        : { device_feature_external_id: ids.feature(key), state: value },
    );
    // The SDK sends only the values that changed (and the heartbeat).
    await this.gladys.publishChangedStates(states, { heartbeat: this.timings.heartbeatMs });
    record.published = values;
  }

  async publishAllStates() {
    for (const record of this.records.values()) {
      try {
        await this.publishStates(record);
      } catch (err) {
        this.backgroundFailed(err);
      }
    }
  }

  /** The user added a device: send its states again, nudge the widget. */
  async onDeviceCreated(device) {
    const record = this.resolveDevice(device?.external_id);
    if (!record) {
      return;
    }
    record.published = {};
    this.gladys.forgetPublishedStates(device.external_id);
    await this.publishStates(record);
    await this.publishTransports([record]);
    await this.checkTriggers(record);
    this.requestWidgetRefresh();
  }

  async publishTransports(records = [...this.records.values()]) {
    const entries = records
      .filter((record) => this.isCreated(record))
      .map((record) => ({
        external_id: deviceIds(this.gladys, record.id).device,
        transport: record.reachable === false ? 'unreachable' : 'local',
      }));
    if (entries.length > 0) {
      await this.gladys.publishTransports(entries);
    }
  }

  async publishConnectionStatus() {
    if (this.config.hosts.length === 0) {
      await this.gladys.setConnectionStatus(false, CONNECTION_TEXT.noHost);
    } else if (this.reachableCount() === 0) {
      await this.gladys.setConnectionStatus(false, CONNECTION_TEXT.noAnswer);
    } else {
      await this.gladys.setConnectionStatus(true);
    }
  }

  requestWidgetRefresh() {
    this.gladys.requestWidgetRefresh(WIDGET_KEY);
  }

  // --- Scene triggers --------------------------------------------------------------

  /**
   * Filter: fires once when the days left reach the configured warning (or
   * 0), again only after a reset of the counter. CO2: fires when the level
   * crosses the threshold upwards, armed again under threshold - 100 ppm.
   */
  async checkTriggers(record) {
    if (!record.readings || !this.isCreated(record)) {
      return;
    }
    const { filterDays, co2 } = record.readings;
    const device = deviceIds(this.gladys, record.id).device;
    const texts = triggerText(this.config.language);
    if (typeof filterDays === 'number') {
      const due = filterDays <= this.config.filterWarningDays;
      if (due && record.filterAlertDays === null) {
        record.filterAlertDays = filterDays;
        await this.save();
        logger.info(`${this.label(record)}: filter to replace (${filterDays} days left)`);
        this.track(
          this.gladys.publishSceneEvent(TRIGGERS.FILTER, {
            device,
            days_left: filterDays,
            message: texts.filter(this.label(record), filterDays),
          }),
        );
      } else if (record.filterAlertDays !== null && filterDays > record.filterAlertDays && !due) {
        record.filterAlertDays = null;
        await this.save();
      }
    }
    if (record.caps.co2 && typeof co2 === 'number') {
      const threshold = this.config.co2Threshold;
      if (record.co2High === null) {
        record.co2High = co2 >= threshold;
      } else if (!record.co2High && co2 >= threshold) {
        record.co2High = true;
        logger.info(`${this.label(record)}: CO2 at ${co2} ppm (threshold ${threshold})`);
        this.track(
          this.gladys.publishSceneEvent(TRIGGERS.CO2, {
            device,
            co2,
            threshold,
            message: texts.co2(this.label(record), co2),
          }),
        );
      } else if (record.co2High && co2 < threshold - CO2_HYSTERESIS) {
        record.co2High = false;
      }
    }
  }

  // --- Commands --------------------------------------------------------------------

  /** Write variables, then read the unit so Gladys gets the real state. */
  async send(record, writes) {
    const link = this.linkOf(record);
    if (!link) {
      throw new ActionFailure(ERRORS.unknownDevice);
    }
    await this.exclusive(link, async () => {
      try {
        for (const [name, value] of writes) {
          await link.client.setVar(name, value);
        }
      } catch (err) {
        if (err instanceof RensonError) {
          logger.warn(`${this.label(record)}: command failed: ${err.message}`);
          throw new ActionFailure(err.code === 'http' ? ERRORS.refused : ERRORS.unreachable);
        }
        throw err;
      }
      await this.read(link);
    });
  }

  async setValue(device, feature, value) {
    const record = this.require(device?.external_id);
    const ids = deviceIds(this.gladys, record.id);
    if (feature?.external_id === ids.feature(FEATURE_KEYS.LEVEL)) {
      await this.setLevel(device.external_id, Number(value));
    } else if (feature?.external_id === ids.feature(FEATURE_KEYS.MODE)) {
      await this.setMode(device.external_id, String(value));
    } else {
      throw new Error(`${feature?.external_id} is read-only`);
    }
  }

  /** 1-4: that level, manually; 0: holiday (the unit's minimum). */
  async setLevel(deviceExternalId, level) {
    const record = this.require(deviceExternalId);
    if (!Number.isInteger(level) || level < 0 || level > 4) {
      throw new ActionFailure(ERRORS.badLevel);
    }
    const manual = level === 0 ? MANUAL.HOLIDAY : MANUAL.level(level);
    logger.info(`${this.label(record)}: ventilation level ${manual}`);
    await this.send(record, [[FIELDS.MANUAL_LEVEL, manual]]);
  }

  async setMode(deviceExternalId, mode) {
    const record = this.require(deviceExternalId);
    if (!MODES.includes(mode)) {
      throw new ActionFailure(ERRORS.badMode);
    }
    const current = record.readings?.level;
    const manual = {
      auto: MANUAL.AUTO,
      // Manual keeps the level the unit runs at (2 if it is unknown or 0).
      manual: MANUAL.level(LEVELS.includes(current) ? current : 2),
      breeze: MANUAL.BREEZE,
      holiday: MANUAL.HOLIDAY,
    }[mode];
    logger.info(`${this.label(record)}: mode ${mode}`);
    await this.send(record, [[FIELDS.MANUAL_LEVEL, manual]]);
  }

  /**
   * The unit's own timer: a level for some minutes, then back to what it did.
   * @returns {Promise<Date>} the end of the boost
   */
  async startBoost(deviceExternalId, level, minutes) {
    const record = this.require(deviceExternalId);
    const lvl = Number(level);
    const min = Number(minutes);
    if (!LEVELS.includes(lvl)) {
      throw new ActionFailure(ERRORS.badLevel);
    }
    if (!Number.isInteger(min) || min < BOOST_MINUTES.min || min > BOOST_MINUTES.max) {
      throw new ActionFailure(ERRORS.badMinutes);
    }
    logger.info(`${this.label(record)}: level ${lvl} for ${min} min`);
    await this.send(record, [[FIELDS.TIMER, `${min} min ${MANUAL.level(lvl)}`]]);
    record.boostUntil = this.now() + min * 60_000;
    record.boostTimer = { minutes: min, level: lvl };
    return new Date(record.boostUntil);
  }

  /**
   * The running timer of a unit, or null. A boost started here ends at its
   * own end time, even if the unit keeps the timer text (not verified on a
   * real unit).
   */
  activeTimer(record) {
    const timer = record.readings?.timer ?? null;
    if (!timer || (record.boostUntil !== null && this.now() >= record.boostUntil)) {
      return null;
    }
    return timer;
  }

  /** After a filter change: days left = the filter interval of the unit. */
  async resetFilter(deviceExternalId) {
    const record = this.require(deviceExternalId);
    const preset = record.readings?.filterPreset;
    if (typeof preset !== 'number') {
      throw new ActionFailure(ERRORS.noFilterPreset);
    }
    logger.info(`${this.label(record)}: filter counter reset to ${preset} days`);
    await this.send(record, [[FIELDS.FILTER_REMAINING, String(preset)]]);
    return preset;
  }

  /** "Check the units": read every address now. */
  async check() {
    if (this.config.hosts.length === 0) {
      throw new ActionFailure(ERRORS.noHost);
    }
    await this.readAll();
    await this.publishConnectionStatus();
    const hosts = [...this.links.values()].map((link) => {
      const record = link.unitId ? this.records.get(link.unitId) : null;
      return {
        address: link.address,
        label: record ? this.label(record) : null,
        reachable: link.failures === 0 && (link.duplicate || record?.reachable === true),
      };
    });
    if (!hosts.some((entry) => entry.reachable)) {
      throw new ActionFailure(CONNECTION_TEXT.noAnswer);
    }
    return { hosts, invalidHosts: this.config.invalidHosts };
  }
}

/** Fallback id of a unit that does not report its MAC address. */
function addressId(address) {
  return `host-${address.replace(/[^a-z0-9]+/gi, '-').toLowerCase()}`;
}
