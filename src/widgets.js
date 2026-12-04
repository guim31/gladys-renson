// -----------------------------------------------------------------------------
// Dashboard widget (manifest `widgets`, Gladys 5.1+): `ventilation`.
//
// The Gladys device box already has the level, the mode list and the
// sensors. What the widget adds: the unit at a glance (mode, level, the
// running timer and its end, the filter days left in the warning color, the
// bypass), and one-tap buttons for the program, Breeze, a boost run by the
// unit's own timer, and (not shown by default) the filter counter reset.
// Settings hide the tiles, the status list and each button.
//
// Budget (8 components, 2 texts, 1 status, 4 buttons): a caption, two to
// four live tiles (as the buttons leave room), one status list, up to four
// buttons. The running mode is marked by its icon (`check-circle`), never by
// the button style: `primary` is invisible in dark mode.
// -----------------------------------------------------------------------------

import { WIDGET_COLORS } from '@gladysassistant/integration-sdk';
import { FEATURE_KEYS, deviceIds, modeLabel, namesFor } from './devices.js';
import { WIDGET_KEY } from './hub.js';
import { ActionFailure, ERRORS, RESULT_TEXT, render } from './texts.js';

const ACTIVE_ICON = 'check-circle';
export const BOOST_DURATIONS = [15, 30, 60];
export const DEFAULT_BOOST_MINUTES = 30;
export const BOOST_LEVEL = 4;

export const ACTIONS = {
  AUTO: 'mode_1',
  BREEZE: 'mode_2',
  BOOST: 'boost',
  RESET_FILTER: 'reset_filter',
};

export const TEXT = {
  pick: {
    en: 'Choose a Renson unit in the settings of this widget.',
    fr: 'Choisissez une unité Renson dans les réglages de ce widget.',
    de: 'Wähle in den Einstellungen dieses Widgets ein Renson-Gerät aus.',
    es: 'Elija una unidad Renson en la configuración de este widget.',
  },
  unknown: ERRORS.unknownDevice,
  unreachable: {
    en: 'not answering',
    fr: 'ne répond pas',
    de: 'antwortet nicht',
    es: 'no responde',
  },
  level: { en: 'Level', fr: 'Niveau', de: 'Stufe', es: 'Nivel' },
  holiday: { en: 'Holiday', fr: 'Vacances', de: 'Urlaub', es: 'Vacaciones' },
  timer: { en: 'Timer', fr: 'Minuterie', de: 'Timer', es: 'Temporizador' },
  filter: { en: 'Filter', fr: 'Filtre', de: 'Filter', es: 'Filtro' },
  days: { en: 'days', fr: 'jours', de: 'Tage', es: 'días' },
  open: { en: 'Open', fr: 'Ouvert', de: 'Offen', es: 'Abierto' },
  closed: { en: 'Closed', fr: 'Fermé', de: 'Geschlossen', es: 'Cerrado' },
  bypass: { en: 'Bypass', fr: 'Bypass', de: 'Bypass', es: 'Bypass' },
  auto: { en: 'Program', fr: 'Programme', de: 'Programm', es: 'Programa' },
  breeze: { en: 'Breeze', fr: 'Breeze', de: 'Breeze', es: 'Breeze' },
  boost: { en: 'Boost', fr: 'Boost', de: 'Boost', es: 'Impulso' },
  resetFilter: {
    en: 'Filter replaced',
    fr: 'Filtre changé',
    de: 'Filter gewechselt',
    es: 'Filtro cambiado',
  },
};

const t = (text, language) => text[language] ?? text.en;

/** Boost duration of the widget settings, in minutes. */
export function boostMinutes(settings) {
  const minutes = Number(settings?.boost_minutes);
  return BOOST_DURATIONS.includes(minutes) ? minutes : DEFAULT_BOOST_MINUTES;
}

const enabled = (settings, key, fallback) =>
  typeof settings?.[key] === 'boolean' ? settings[key] : fallback;

// The buttons of the `buttons` setting (values are permanent).
export const BUTTONS = ['program', 'breeze', 'boost', 'filter_reset'];
export const DEFAULT_BUTTONS = ['program', 'breeze', 'boost'];

/** The buttons chosen in the widget settings, in display order. */
export function buttonsOf(settings) {
  const chosen = Array.isArray(settings?.buttons) ? settings.buttons : DEFAULT_BUTTONS;
  return BUTTONS.filter((button) => chosen.includes(button));
}

function message(text, language) {
  return {
    ttl_seconds: 300,
    components: [{ type: 'text', variant: 'body', text: t(text, language) }],
  };
}

const levelText = (level, language) =>
  level === 0 ? t(TEXT.holiday, language) : `${t(TEXT.level, language)} ${level}`;

async function get(hub, { settings, language = 'en' }) {
  const record = settings?.device ? hub.resolveDevice(settings.device) : null;
  if (!record) {
    return message(settings?.device ? TEXT.unknown : TEXT.pick, language);
  }
  const readings = record.readings ?? {};
  const timer = hub.activeTimer(record);
  const buttons = buttonsOf(settings);
  const ids = deviceIds(hub.gladys, record.id);
  const names = namesFor(language);

  // "Not answering" first: the core cuts a caption over 80 characters.
  const caption = [hub.label(record), record.address];
  if (record.reachable === false) {
    caption.unshift(t(TEXT.unreachable, language));
  }
  const components = [{ type: 'text', variant: 'caption', text: caption.join(' · ').slice(0, 80) }];

  const tiles = [
    record.caps.co2 && [FEATURE_KEYS.CO2, 'wind'],
    [FEATURE_KEYS.HUMIDITY, 'droplet'],
    [FEATURE_KEYS.INDOOR_TEMPERATURE, 'home'],
    [FEATURE_KEYS.OUTDOOR_TEMPERATURE, 'sun'],
  ].filter(Boolean);
  // The core budget is 8 components: the tiles give way to the buttons shown.
  const showStatus = enabled(settings, 'show_status', true);
  const room = 8 - 1 - (showStatus ? 1 : 0) - buttons.length;
  for (const [key, icon] of enabled(settings, 'show_tiles', true) ? tiles.slice(0, room) : []) {
    components.push({
      type: 'value',
      device_feature: ids.feature(key),
      label: names[key],
      icon,
    });
  }

  const items = [];
  if (readings.mode) {
    items.push({
      label: names[FEATURE_KEYS.MODE],
      icon: 'sliders',
      value: modeLabel(readings.mode, language),
      color: WIDGET_COLORS.NEUTRAL,
    });
  }
  if (typeof readings.level === 'number') {
    items.push({
      label: names[FEATURE_KEYS.LEVEL],
      icon: 'wind',
      value: levelText(readings.level, language),
      color: readings.level >= 3 ? WIDGET_COLORS.INFO : WIDGET_COLORS.NEUTRAL,
    });
  }
  if (timer) {
    items.push({
      label: t(TEXT.timer, language),
      icon: 'clock',
      value: `${levelText(timer.level, language)} · ${timer.minutes} min`,
      color: WIDGET_COLORS.INFO,
    });
  }
  if (typeof readings.filterDays === 'number') {
    const due = readings.filterDays <= hub.config.filterWarningDays;
    items.push({
      label: t(TEXT.filter, language),
      icon: 'tool',
      value: `${readings.filterDays} ${t(TEXT.days, language)}`,
      color: due ? WIDGET_COLORS.WARNING : WIDGET_COLORS.SUCCESS,
    });
  }
  if (typeof readings.bypass === 'boolean') {
    items.push({
      label: t(TEXT.bypass, language),
      icon: 'shuffle',
      value: t(readings.bypass ? TEXT.open : TEXT.closed, language),
      color: WIDGET_COLORS.NEUTRAL,
    });
  }
  if (showStatus && items.length > 0) {
    components.push({ type: 'status', items });
  }

  const specs = {
    program: {
      label: t(TEXT.auto, language),
      icon: readings.mode === 'auto' && !timer ? ACTIVE_ICON : 'calendar',
      action: { key: ACTIONS.AUTO },
    },
    breeze: {
      label: t(TEXT.breeze, language),
      icon: readings.mode === 'breeze' && !timer ? ACTIVE_ICON : 'sunset',
      action: { key: ACTIONS.BREEZE },
    },
    boost: {
      label: `${t(TEXT.boost, language)} ${boostMinutes(settings)} min`,
      icon: timer ? ACTIVE_ICON : 'zap',
      action: { key: ACTIONS.BOOST },
    },
    filter_reset: {
      label: t(TEXT.resetFilter, language),
      icon: 'refresh-cw',
      action: { key: ACTIONS.RESET_FILTER, confirm: true },
    },
  };
  for (const button of buttons) {
    components.push({ type: 'button', style: 'secondary', ...specs[button] });
  }
  return { ttl_seconds: 60, components };
}

async function action(hub, { actionKey, settings }) {
  const device = settings?.device;
  if (!device) {
    throw new ActionFailure(TEXT.pick);
  }
  const modeMessage = (mode) =>
    Object.fromEntries(
      Object.keys(RESULT_TEXT.mode).map((language) => [
        language,
        RESULT_TEXT.mode[language](modeLabel(mode, language)),
      ]),
    );
  switch (actionKey) {
    case ACTIONS.AUTO:
      await hub.setMode(device, 'auto');
      return { message: modeMessage('auto') };
    case ACTIONS.BREEZE:
      await hub.setMode(device, 'breeze');
      return { message: modeMessage('breeze') };
    case ACTIONS.BOOST: {
      const minutes = boostMinutes(settings);
      await hub.startBoost(device, BOOST_LEVEL, minutes);
      return { message: render(RESULT_TEXT.boost, BOOST_LEVEL, minutes) };
    }
    case ACTIONS.RESET_FILTER: {
      const days = await hub.resetFilter(device);
      return { message: render(RESULT_TEXT.filterReset, days) };
    }
    default:
      throw new Error(`Unknown action ${actionKey}`);
  }
}

export const WIDGETS = {
  [WIDGET_KEY]: { get, action },
};
