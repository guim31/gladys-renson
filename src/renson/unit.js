// -----------------------------------------------------------------------------
// From the raw values of a unit (src/renson/client.js) to what the
// integration uses: identity, sensors present, readings, and the values the
// unit expects for each command. Names and formats are those of the
// `renson-endura-delta` library and of its real response (test fixture).
// -----------------------------------------------------------------------------

export const FIELDS = {
  MAC: 'MAC',
  DEVICE_TYPE: 'Device type',
  DEVICE_NAME: 'Device name',
  FIRMWARE: 'Firmware version',
  CO2: 'CO2',
  IAQ: 'IAQ',
  INDOOR_TEMPERATURE: 'T11',
  OUTDOOR_TEMPERATURE: 'T21',
  HUMIDITY: 'RH11',
  CURRENT_LEVEL: 'Current ventilation level',
  MANUAL_LEVEL: 'Manual level',
  BREEZE_LEVEL: 'Breeze level',
  TIMER: 'Ventilation timer',
  FILTER_REMAINING: 'Filter remaining time',
  FILTER_PRESET: 'Filter preset time',
  BYPASS_LEVEL: 'Bypass level',
  FROST_PROTECTION: 'Frost protection active',
};

// Values of `Manual level`: "Off" gives the unit back to its program.
export const MANUAL = {
  AUTO: 'Off',
  BREEZE: 'Breeze',
  HOLIDAY: 'Holiday',
  level: (level) => `Level${level}`,
};

// The ventilation modes of the integration (values are permanent: they are
// stored in Gladys as the `mode` feature state and in scenes).
export const MODES = ['auto', 'manual', 'breeze', 'holiday'];

export const LEVELS = [1, 2, 3, 4];

const number = (raw) => {
  if (raw === undefined || String(raw).trim() === '') {
    return undefined;
  }
  const value = Number(raw);
  return Number.isFinite(value) ? value : undefined;
};

const round = (value, digits) =>
  value === undefined ? undefined : Math.round(value * 10 ** digits) / 10 ** digits;

const within = (value, min, max) =>
  value !== undefined && value >= min && value <= max ? value : undefined;

const flag = (raw) => {
  const value = number(raw);
  return value === undefined ? undefined : value !== 0;
};

/** "Auto Level3" → 3, "Level2" → 2, "Breeze" → "breeze", "Holiday" → 0. */
function levelToken(raw) {
  const token = String(raw ?? '')
    .trim()
    .split(/\s+/)
    .pop()
    .toLowerCase();
  const match = token.match(/^level([1-4])$/);
  if (match) {
    return Number(match[1]);
  }
  if (token === 'holiday' || token === 'off') {
    return 0;
  }
  return token === 'breeze' ? 'breeze' : undefined;
}

/** `Manual level` → mode of the integration. */
export function modeOf(manual) {
  const token = levelToken(manual);
  if (typeof manual !== 'string' || manual.trim() === '') {
    return undefined;
  }
  if (/^off$/i.test(manual.trim())) {
    return 'auto';
  }
  if (token === 'breeze') {
    return 'breeze';
  }
  if (token === 0) {
    return 'holiday';
  }
  return typeof token === 'number' ? 'manual' : undefined;
}

/** "30 min Level4" → { minutes: 30, level: 4 }; "0 min Level4" → null. */
export function timerOf(raw) {
  const match = String(raw ?? '').match(/^\s*(\d+)\s*min\s+Level([1-4])\s*$/i);
  if (!match || Number(match[1]) === 0) {
    return null;
  }
  return { minutes: Number(match[1]), level: Number(match[2]) };
}

/** "11:22:AA:BC:B2:45" → "1122aabcb245"; null when not a MAC address. */
export function macId(raw) {
  const hex = String(raw ?? '')
    .toLowerCase()
    .replace(/[^0-9a-f]/g, '');
  return hex.length === 12 && hex !== '000000000000' ? hex : null;
}

/**
 * Identity and sensors of a unit. The `Device type` string lists the sensor
 * options ("ED 330 T2/B2 L SHT IAQ CO2 W02"): a unit without the CO2 or IAQ
 * option gets no feature for it. A unit that does not say keeps both.
 * @param {Map<string, string>} values
 */
export function describeUnit(values) {
  const deviceType = (values.get(FIELDS.DEVICE_TYPE) ?? '').trim();
  const tokens = deviceType.toUpperCase().split(/[\s/]+/);
  const option = (token, field) => (deviceType ? tokens.includes(token) : values.has(field));
  const firmware = (values.get(FIELDS.FIRMWARE) ?? '').trim().split(/\s+/).pop() || null;
  return {
    id: macId(values.get(FIELDS.MAC)),
    deviceType: deviceType || null,
    name: (values.get(FIELDS.DEVICE_NAME) ?? '').trim() || null,
    firmware,
    caps: {
      co2: option('CO2', FIELDS.CO2),
      iaq: option('IAQ', FIELDS.IAQ),
    },
  };
}

/**
 * The readings of a unit. A value missing or out of range is undefined: it is
 * not published, the previous one stays.
 * @param {Map<string, string>} values
 */
export function readingsOf(values) {
  const current = levelToken(values.get(FIELDS.CURRENT_LEVEL));
  const breezeLevel = levelToken(values.get(FIELDS.BREEZE_LEVEL));
  // In Breeze the unit runs at the breeze level (as Home Assistant shows it).
  const level =
    current === 'breeze' ? (typeof breezeLevel === 'number' ? breezeLevel : undefined) : current;
  const filterDays = within(number(values.get(FIELDS.FILTER_REMAINING)), 0, 10000);
  const filterPreset = within(number(values.get(FIELDS.FILTER_PRESET)), 1, 10000);
  const bypass = within(number(values.get(FIELDS.BYPASS_LEVEL)), 0, 100);
  return {
    co2: round(within(number(values.get(FIELDS.CO2)), 0, 20000), 0),
    iaq: round(within(number(values.get(FIELDS.IAQ)), 0, 20000), 0),
    indoorTemperature: round(within(number(values.get(FIELDS.INDOOR_TEMPERATURE)), -40, 80), 1),
    outdoorTemperature: round(within(number(values.get(FIELDS.OUTDOOR_TEMPERATURE)), -50, 80), 1),
    humidity: round(within(number(values.get(FIELDS.HUMIDITY)), 0, 100), 1),
    level,
    mode: modeOf(values.get(FIELDS.MANUAL_LEVEL)),
    timer: timerOf(values.get(FIELDS.TIMER)),
    filterDays: round(filterDays, 0),
    filterPreset: round(filterPreset, 0),
    filterLife:
      filterDays !== undefined && filterPreset !== undefined
        ? Math.max(0, Math.min(100, Math.round((filterDays / filterPreset) * 100)))
        : undefined,
    bypass: bypass === undefined ? undefined : bypass > 0,
    bypassLevel: round(bypass, 0),
    frostProtection: flag(values.get(FIELDS.FROST_PROTECTION)),
  };
}
