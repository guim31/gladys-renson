// -----------------------------------------------------------------------------
// Texts the integration sends to Gladys outside the widget (src/widgets.js):
// connection status, errors and results of the actions, scene trigger
// messages, the "Check the units" report. Four languages, the four of the
// Gladys interface; German says "du", Spanish "usted". test/i18n.test.js
// checks every table.
// -----------------------------------------------------------------------------

/**
 * A failure shown in red by Gladys (an action, a scene action, a widget
 * button): the message is the multi-language object, English for the logs.
 */
export class ActionFailure extends Error {
  constructor(text) {
    super(text.en);
    this.name = 'ActionFailure';
    this.message = text;
  }
}

export const INIT_FAILED = {
  en: 'Initialization failed, check the integration logs.',
  fr: "L'initialisation a échoué, consultez les logs de l'intégration.",
  de: 'Initialisierung fehlgeschlagen, sieh dir die Protokolle der Integration an.',
  es: 'La inicialización ha fallado, consulte los registros de la integración.',
};

// Shown by Gladys under the integration name when it is not connected.
export const CONNECTION_TEXT = {
  noHost: {
    en: 'Enter the IP address of your Renson unit in the configuration.',
    fr: "Saisissez l'adresse IP de votre unité Renson dans la configuration.",
    de: 'Gib die IP-Adresse deines Renson-Geräts in der Konfiguration ein.',
    es: 'Introduzca la dirección IP de su unidad Renson en la configuración.',
  },
  noAnswer: {
    en: 'No Renson unit answers. Check its IP address and its network connection.',
    fr: 'Aucune unité Renson ne répond. Vérifiez son adresse IP et sa connexion au réseau.',
    de: 'Kein Renson-Gerät antwortet. Prüfe seine IP-Adresse und seine Netzwerkverbindung.',
    es: 'Ninguna unidad Renson responde. Compruebe su dirección IP y su conexión a la red.',
  },
};

export const ERRORS = {
  unknownDevice: {
    en: 'This Renson unit is unknown: check its IP address in the integration.',
    fr: "Cette unité Renson est inconnue : vérifiez son adresse IP dans l'intégration.",
    de: 'Dieses Renson-Gerät ist unbekannt: Prüfe seine IP-Adresse in der Integration.',
    es: 'Esta unidad Renson es desconocida: compruebe su dirección IP en la integración.',
  },
  unreachable: {
    en: 'The Renson unit does not answer. Check that it is on and on the network.',
    fr: "L'unité Renson ne répond pas. Vérifiez qu'elle est allumée et sur le réseau.",
    de: 'Das Renson-Gerät antwortet nicht. Prüfe, ob es eingeschaltet und im Netzwerk ist.',
    es: 'La unidad Renson no responde. Compruebe que está encendida y en la red.',
  },
  refused: {
    en: 'The Renson unit refused the command.',
    fr: "L'unité Renson a refusé la commande.",
    de: 'Das Renson-Gerät hat den Befehl abgelehnt.',
    es: 'La unidad Renson ha rechazado la orden.',
  },
  badLevel: {
    en: 'Unknown ventilation level: choose 1 to 4 (0 for holiday).',
    fr: 'Niveau de ventilation inconnu : choisissez 1 à 4 (0 pour vacances).',
    de: 'Unbekannte Lüftungsstufe: Wähle 1 bis 4 (0 für Urlaub).',
    es: 'Nivel de ventilación desconocido: elija de 1 a 4 (0 para vacaciones).',
  },
  badMode: {
    en: 'Unknown ventilation mode.',
    fr: 'Mode de ventilation inconnu.',
    de: 'Unbekannter Lüftungsmodus.',
    es: 'Modo de ventilación desconocido.',
  },
  badMinutes: {
    en: 'Choose a duration from 5 to 720 minutes.',
    fr: 'Choisissez une durée de 5 à 720 minutes.',
    de: 'Wähle eine Dauer von 5 bis 720 Minuten.',
    es: 'Elija una duración de 5 a 720 minutos.',
  },
  noFilterPreset: {
    en: 'The unit has not reported its filter interval yet: try again in a minute.',
    fr: "L'unité n'a pas encore donné la durée de son filtre : réessayez dans une minute.",
    de: 'Das Gerät hat sein Filterintervall noch nicht gemeldet: Versuch es in einer Minute erneut.',
    es: 'La unidad aún no ha indicado la duración de su filtro: inténtelo en un minuto.',
  },
  noDevice: {
    en: 'Choose a Renson unit.',
    fr: 'Choisissez une unité Renson.',
    de: 'Wähle ein Renson-Gerät.',
    es: 'Elija una unidad Renson.',
  },
  noHost: {
    en: 'No IP address in the configuration.',
    fr: 'Aucune adresse IP dans la configuration.',
    de: 'Keine IP-Adresse in der Konfiguration.',
    es: 'No hay ninguna dirección IP en la configuración.',
  },
};

/** One multi-language text from a table of functions. */
export const render = (table, ...args) =>
  Object.fromEntries(Object.entries(table).map(([language, fn]) => [language, fn(...args)]));

export const RESULT_TEXT = {
  boost: {
    en: (level, minutes) => `Level ${level} for ${minutes} min, then back to the previous mode.`,
    fr: (level, minutes) =>
      `Niveau ${level} pendant ${minutes} min, puis retour au mode précédent.`,
    de: (level, minutes) => `Stufe ${level} für ${minutes} Min., dann zurück zum vorherigen Modus.`,
    es: (level, minutes) => `Nivel ${level} durante ${minutes} min, luego vuelve al modo anterior.`,
  },
  filterReset: {
    en: (days) => `Filter counter reset: ${days} days.`,
    fr: (days) => `Compteur du filtre remis à zéro : ${days} jours.`,
    de: (days) => `Filterzähler zurückgesetzt: ${days} Tage.`,
    es: (days) => `Contador del filtro reiniciado: ${days} días.`,
  },
  mode: {
    en: (label) => `Mode: ${label}`,
    fr: (label) => `Mode : ${label}`,
    de: (label) => `Modus: ${label}`,
    es: (label) => `Modo: ${label}`,
  },
};

// Messages of the scene triggers, in the language of the configuration.
export const TRIGGER_TEXT = {
  en: {
    filter: (name, days) =>
      days > 0 ? `${name}: filter to replace in ${days} days` : `${name}: filter to replace`,
    co2: (name, ppm) => `${name}: CO2 at ${ppm} ppm`,
  },
  fr: {
    filter: (name, days) =>
      days > 0 ? `${name} : filtre à changer dans ${days} jours` : `${name} : filtre à changer`,
    co2: (name, ppm) => `${name} : CO2 à ${ppm} ppm`,
  },
  de: {
    filter: (name, days) =>
      days > 0 ? `${name}: Filter in ${days} Tagen wechseln` : `${name}: Filter wechseln`,
    co2: (name, ppm) => `${name}: CO2 bei ${ppm} ppm`,
  },
  es: {
    filter: (name, days) =>
      days > 0 ? `${name}: cambiar el filtro en ${days} días` : `${name}: cambiar el filtro`,
    co2: (name, ppm) => `${name}: CO2 a ${ppm} ppm`,
  },
};

export const triggerText = (language) => TRIGGER_TEXT[language] ?? TRIGGER_TEXT.en;

// The pieces of the "Check the units" report, one table per language.
export const CHECK_TEXT = {
  en: {
    count: (total, reachable) => `${total} address(es), ${reachable} answering:`,
    unreachable: 'not answering',
    ignored: (list) => `Ignored addresses: ${list}.`,
  },
  fr: {
    count: (total, reachable) => `${total} adresse(s), ${reachable} répondent :`,
    unreachable: 'ne répond pas',
    ignored: (list) => `Adresses ignorées : ${list}.`,
  },
  de: {
    count: (total, reachable) => `${total} Adresse(n), davon ${reachable} erreichbar:`,
    unreachable: 'antwortet nicht',
    ignored: (list) => `Ignorierte Adressen: ${list}.`,
  },
  es: {
    count: (total, reachable) => `${total} dirección(es), ${reachable} responden:`,
    unreachable: 'no responde',
    ignored: (list) => `Direcciones ignoradas: ${list}.`,
  },
};

/**
 * The report of the "Check the units" action, in every language.
 * @param {{ hosts: Array<{ address: string, label: string|null, reachable: boolean }>,
 *   invalidHosts: string[] }} summary
 */
export function checkMessage(summary) {
  return Object.fromEntries(
    Object.entries(CHECK_TEXT).map(([language, text]) => {
      const reachable = summary.hosts.filter((entry) => entry.reachable).length;
      const list = summary.hosts.map((entry) =>
        entry.reachable
          ? `${entry.label ? `${entry.label} ` : ''}${entry.address}`
          : `${entry.address} (${text.unreachable})`,
      );
      const lines = [text.count(summary.hosts.length, reachable), `${list.join(', ')}.`];
      if (summary.invalidHosts.length > 0) {
        lines.push(text.ignored(summary.invalidHosts.slice(0, 3).join(', ')));
      }
      return [language, lines.join(' ')];
    }),
  );
}
