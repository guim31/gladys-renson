// -----------------------------------------------------------------------------
// From a Renson Endura Delta unit to a Gladys device, and back.
//
// One Gladys device per unit, keyed on the MAC address it reports (its IP
// address may change). Category/type couples are those the Gladys front
// knows (test/gladys-rules.test.js):
//   - the ventilation level is `fan/speed` 0-4 (0 = holiday, the unit's
//     minimum; 1-4 = the four levels), writable;
//   - the Renson modes (auto program, manual, breeze, holiday) are not the
//     FAN_MODE scale of Gladys (off, low, medium, high, auto): a `text/select`;
//   - the IAQ sensor reports a CO2 equivalent in ppm: a second `co2-sensor`;
//   - the filter: life left in percent (`hepa-filter-monitoring`, its generic
//     label reads well) and the days left (`duration`, days).
//
// Feature keys are part of the external ids: permanent.
// -----------------------------------------------------------------------------

import {
  DEVICE_FEATURE_CATEGORIES as CATEGORIES,
  DEVICE_FEATURE_TYPES as TYPES,
  DEVICE_FEATURE_UNITS as UNITS,
} from '@gladysassistant/integration-sdk';
import { MODES } from './renson/unit.js';

export const DEVICE_TYPE = 'ventilation';

export const FEATURE_KEYS = {
  LEVEL: 'ventilation-level',
  MODE: 'mode',
  CO2: 'co2',
  AIR_QUALITY: 'air-quality',
  INDOOR_TEMPERATURE: 'indoor-temperature',
  OUTDOOR_TEMPERATURE: 'outdoor-temperature',
  HUMIDITY: 'humidity',
  FILTER_LIFE: 'filter-life',
  FILTER_DAYS: 'filter-days',
  BYPASS: 'bypass',
  FROST_PROTECTION: 'frost-protection',
};

// Feature names are frozen when the user creates the device: written in the
// language chosen in the configuration at that moment.
export const NAMES = {
  en: {
    [FEATURE_KEYS.LEVEL]: 'Ventilation level',
    [FEATURE_KEYS.MODE]: 'Ventilation mode',
    [FEATURE_KEYS.CO2]: 'CO2',
    [FEATURE_KEYS.AIR_QUALITY]: 'Air quality (IAQ)',
    [FEATURE_KEYS.INDOOR_TEMPERATURE]: 'Indoor temperature',
    [FEATURE_KEYS.OUTDOOR_TEMPERATURE]: 'Outdoor temperature',
    [FEATURE_KEYS.HUMIDITY]: 'Humidity',
    [FEATURE_KEYS.FILTER_LIFE]: 'Filter life',
    [FEATURE_KEYS.FILTER_DAYS]: 'Filter (days left)',
    [FEATURE_KEYS.BYPASS]: 'Bypass open',
    [FEATURE_KEYS.FROST_PROTECTION]: 'Frost protection',
  },
  fr: {
    [FEATURE_KEYS.LEVEL]: 'Niveau de ventilation',
    [FEATURE_KEYS.MODE]: 'Mode de ventilation',
    [FEATURE_KEYS.CO2]: 'CO2',
    [FEATURE_KEYS.AIR_QUALITY]: "Qualité de l'air (IAQ)",
    [FEATURE_KEYS.INDOOR_TEMPERATURE]: 'Température intérieure',
    [FEATURE_KEYS.OUTDOOR_TEMPERATURE]: 'Température extérieure',
    [FEATURE_KEYS.HUMIDITY]: 'Humidité',
    [FEATURE_KEYS.FILTER_LIFE]: 'Durée de vie du filtre',
    [FEATURE_KEYS.FILTER_DAYS]: 'Filtre (jours restants)',
    [FEATURE_KEYS.BYPASS]: 'Bypass ouvert',
    [FEATURE_KEYS.FROST_PROTECTION]: 'Protection antigel',
  },
  de: {
    [FEATURE_KEYS.LEVEL]: 'Lüftungsstufe',
    [FEATURE_KEYS.MODE]: 'Lüftungsmodus',
    [FEATURE_KEYS.CO2]: 'CO2',
    [FEATURE_KEYS.AIR_QUALITY]: 'Luftqualität (IAQ)',
    [FEATURE_KEYS.INDOOR_TEMPERATURE]: 'Innentemperatur',
    [FEATURE_KEYS.OUTDOOR_TEMPERATURE]: 'Außentemperatur',
    [FEATURE_KEYS.HUMIDITY]: 'Luftfeuchtigkeit',
    [FEATURE_KEYS.FILTER_LIFE]: 'Filterlebensdauer',
    [FEATURE_KEYS.FILTER_DAYS]: 'Filter (Resttage)',
    [FEATURE_KEYS.BYPASS]: 'Bypass offen',
    [FEATURE_KEYS.FROST_PROTECTION]: 'Frostschutz',
  },
  es: {
    [FEATURE_KEYS.LEVEL]: 'Nivel de ventilación',
    [FEATURE_KEYS.MODE]: 'Modo de ventilación',
    [FEATURE_KEYS.CO2]: 'CO2',
    [FEATURE_KEYS.AIR_QUALITY]: 'Calidad del aire (IAQ)',
    [FEATURE_KEYS.INDOOR_TEMPERATURE]: 'Temperatura interior',
    [FEATURE_KEYS.OUTDOOR_TEMPERATURE]: 'Temperatura exterior',
    [FEATURE_KEYS.HUMIDITY]: 'Humedad',
    [FEATURE_KEYS.FILTER_LIFE]: 'Vida útil del filtro',
    [FEATURE_KEYS.FILTER_DAYS]: 'Filtro (días restantes)',
    [FEATURE_KEYS.BYPASS]: 'Bypass abierto',
    [FEATURE_KEYS.FROST_PROTECTION]: 'Protección antihielo',
  },
};

export const MODE_LABELS = {
  en: { auto: 'Auto (program)', manual: 'Manual', breeze: 'Breeze', holiday: 'Holiday' },
  fr: { auto: 'Auto (programme)', manual: 'Manuel', breeze: 'Breeze', holiday: 'Vacances' },
  de: { auto: 'Auto (Programm)', manual: 'Manuell', breeze: 'Breeze', holiday: 'Urlaub' },
  es: { auto: 'Auto (programa)', manual: 'Manual', breeze: 'Breeze', holiday: 'Vacaciones' },
};

export const namesFor = (language) => NAMES[language] ?? NAMES.en;
export const modeLabel = (mode, language) => (MODE_LABELS[language] ?? MODE_LABELS.en)[mode];

/** External ids of the Gladys device of a unit. */
export const deviceIds = (gladys, unitId) => gladys.externalIds(DEVICE_TYPE, unitId);

/** "Renson Endura Delta", with the name set in the Renson app when there is one. */
export function deviceName(unit) {
  const name = unit.name && !/^endura delta$/i.test(unit.name) ? unit.name : null;
  return name ? `Renson Endura Delta (${name})` : 'Renson Endura Delta';
}

const sensor = (key, category, type, unit, min, max) => ({
  key,
  category,
  type,
  unit,
  min,
  max,
  read_only: true,
  history: true,
});

/**
 * Feature specs of a unit, in publication order.
 * @param {{ co2: boolean, iaq: boolean }} caps
 * @param {string} language
 */
export function featureSpecs(caps, language) {
  const names = namesFor(language);
  const specs = [
    {
      key: FEATURE_KEYS.LEVEL,
      category: CATEGORIES.FAN,
      type: TYPES.FAN.SPEED,
      min: 0,
      max: 4,
      read_only: false,
      history: true,
    },
    {
      key: FEATURE_KEYS.MODE,
      category: CATEGORIES.TEXT,
      type: TYPES.TEXT.SELECT,
      min: 0,
      max: 0,
      read_only: false,
      history: false,
      supported_options: MODES.map((mode, index) => ({
        value: mode,
        label: modeLabel(mode, language),
        sort_order: index,
      })),
    },
  ];
  if (caps.co2) {
    specs.push(
      sensor(FEATURE_KEYS.CO2, CATEGORIES.CO2_SENSOR, TYPES.SENSOR.INTEGER, UNITS.PPM, 0, 5000),
    );
  }
  if (caps.iaq) {
    specs.push(
      sensor(
        FEATURE_KEYS.AIR_QUALITY,
        CATEGORIES.CO2_SENSOR,
        TYPES.SENSOR.INTEGER,
        UNITS.PPM,
        0,
        5000,
      ),
    );
  }
  specs.push(
    sensor(
      FEATURE_KEYS.INDOOR_TEMPERATURE,
      CATEGORIES.TEMPERATURE_SENSOR,
      TYPES.SENSOR.DECIMAL,
      UNITS.CELSIUS,
      -10,
      50,
    ),
    sensor(
      FEATURE_KEYS.OUTDOOR_TEMPERATURE,
      CATEGORIES.TEMPERATURE_SENSOR,
      TYPES.SENSOR.DECIMAL,
      UNITS.CELSIUS,
      -30,
      50,
    ),
    sensor(
      FEATURE_KEYS.HUMIDITY,
      CATEGORIES.HUMIDITY_SENSOR,
      TYPES.SENSOR.DECIMAL,
      UNITS.PERCENT,
      0,
      100,
    ),
    sensor(
      FEATURE_KEYS.FILTER_LIFE,
      CATEGORIES.HEPA_FILTER_MONITORING,
      TYPES.FILTER_MONITORING.FILTER_LIFE_REMAINING,
      UNITS.PERCENT,
      0,
      100,
    ),
    sensor(
      FEATURE_KEYS.FILTER_DAYS,
      CATEGORIES.DURATION,
      TYPES.DURATION.INTEGER,
      UNITS.DAYS,
      0,
      365,
    ),
    sensor(FEATURE_KEYS.BYPASS, CATEGORIES.INPUT, TYPES.INPUT.BINARY, undefined, 0, 1),
    sensor(FEATURE_KEYS.FROST_PROTECTION, CATEGORIES.INPUT, TYPES.INPUT.BINARY, undefined, 0, 1),
  );
  return specs.map((spec) => ({ ...spec, name: names[spec.key] }));
}

/** Discovery payload of one unit. */
export function buildDevice(gladys, record, language) {
  const ids = deviceIds(gladys, record.id);
  const params = [{ name: 'IP_ADDRESS', value: record.address }];
  if (record.firmware) {
    params.push({ name: 'FIRMWARE', value: record.firmware });
  }
  return {
    name: deviceName(record),
    external_id: ids.device,
    model: record.deviceType || 'Endura Delta',
    // The container reads every unit itself: the Gladys scheduler does not
    // poll external devices reliably (Gladys#3198).
    should_poll: false,
    params,
    features: featureSpecs(record.caps, language).map((spec) => {
      const feature = {
        name: spec.name,
        external_id: ids.feature(spec.key),
        category: spec.category,
        type: spec.type,
        min: spec.min,
        max: spec.max,
        read_only: spec.read_only,
        // A command is followed by a read of the unit: Gladys gets the real state.
        has_feedback: !spec.read_only,
        keep_history: spec.history,
      };
      if (spec.unit) {
        feature.unit = spec.unit;
      }
      if (spec.supported_options) {
        feature.supported_options = spec.supported_options;
      }
      return feature;
    }),
  };
}

/**
 * Feature values of a unit, by feature key: numbers, or `{ text }` for the
 * mode. Only what the last read told.
 */
export function deviceValues(caps, readings) {
  const values = {};
  const put = (key, value) => {
    if (typeof value === 'number' && Number.isFinite(value)) {
      values[key] = value;
    }
  };
  put(FEATURE_KEYS.LEVEL, readings.level);
  if (MODES.includes(readings.mode)) {
    values[FEATURE_KEYS.MODE] = { text: readings.mode };
  }
  if (caps.co2) {
    put(FEATURE_KEYS.CO2, readings.co2);
  }
  if (caps.iaq) {
    put(FEATURE_KEYS.AIR_QUALITY, readings.iaq);
  }
  put(FEATURE_KEYS.INDOOR_TEMPERATURE, readings.indoorTemperature);
  put(FEATURE_KEYS.OUTDOOR_TEMPERATURE, readings.outdoorTemperature);
  put(FEATURE_KEYS.HUMIDITY, readings.humidity);
  put(FEATURE_KEYS.FILTER_LIFE, readings.filterLife);
  put(FEATURE_KEYS.FILTER_DAYS, readings.filterDays);
  if (typeof readings.bypass === 'boolean') {
    values[FEATURE_KEYS.BYPASS] = readings.bypass ? 1 : 0;
  }
  if (typeof readings.frostProtection === 'boolean') {
    values[FEATURE_KEYS.FROST_PROTECTION] = readings.frostProtection ? 1 : 0;
  }
  return values;
}
