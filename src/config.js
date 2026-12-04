// -----------------------------------------------------------------------------
// Integration configuration: defaults (they mirror the `default` values of the
// manifest `config_schema`, see test/manifest.test.js) and normalization, so
// the rest of the code never deals with strings, blanks or `undefined`.
// -----------------------------------------------------------------------------

export const LANGUAGES = ['en', 'fr', 'de', 'es'];

// Seconds between two reads of every unit (`poll_interval` options).
export const POLL_INTERVALS = [10, 15, 30, 60];

// Days of filter life left at which the "filter to replace" trigger fires
// (`filter_warning_days` options); 0 waits for the unit's own end of life.
export const FILTER_WARNINGS = [0, 7, 14, 30];

// CO2 level, in ppm, above which the "CO2 too high" trigger fires
// (`co2_threshold` options).
export const CO2_THRESHOLDS = [800, 1000, 1200, 1500];

export const DEFAULT_CONFIG = {
  hosts: '',
  poll_interval: '30',
  filter_warning_days: '14',
  co2_threshold: '1200',
  language: 'fr',
};

export const HTTP_PORT = 80;
const MAX_HOSTS = 8;
const IPV4 = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/;
// A local name (renson-unit, endura.local): letters, digits, dots, hyphens.
const HOSTNAME =
  /^(?=.{1,253}$)[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?(\.[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?)*$/i;

/**
 * Parse the address list (commas, semicolons, spaces or new lines): IPv4
 * addresses or local host names, each with an optional port.
 * @param {unknown} raw
 * @returns {{ hosts: Array<{ host: string, port: number }>, invalid: string[] }}
 */
export function parseHosts(raw) {
  const hosts = [];
  const invalid = [];
  const entries = typeof raw === 'string' ? raw.split(/[\s,;]+/) : [];
  for (const entry of entries) {
    const text = entry
      .trim()
      .replace(/^https?:\/\//i, '')
      .replace(/\/+$/, '');
    if (!text) {
      continue;
    }
    const match = text.match(/^([^:]+)(?::(\d{1,5}))?$/);
    let host = match?.[1];
    const port = match?.[2] === undefined ? HTTP_PORT : Number(match[2]);
    const ipv4 = host?.match(IPV4);
    if (ipv4) {
      host = ipv4.slice(1, 5).every((part) => Number(part) <= 255)
        ? ipv4.slice(1, 5).map(Number).join('.')
        : null;
    } else if (host && !/^\d+(\.\d+)*$/.test(host) && HOSTNAME.test(host)) {
      host = host.toLowerCase();
    } else {
      host = null;
    }
    if (!host || port < 1 || port > 65535) {
      invalid.push(entry.trim());
      continue;
    }
    if (
      !hosts.some((known) => known.host === host && known.port === port) &&
      hosts.length < MAX_HOSTS
    ) {
      hosts.push({ host, port });
    }
  }
  return { hosts, invalid };
}

/** "192.0.2.10", or "192.0.2.10:8080" off the default port. */
export const addressOf = ({ host, port }) => (port === HTTP_PORT ? host : `${host}:${port}`);

const pick = (value, allowed, fallback) => {
  const number = Number(value);
  return allowed.includes(number) ? number : Number(fallback);
};

/**
 * @param {Record<string, unknown>} raw the configuration returned by the SDK
 */
export function normalizeConfig(raw = {}) {
  const source = raw && typeof raw === 'object' ? raw : {};
  const { hosts, invalid } = parseHosts(
    typeof source.hosts === 'string' ? source.hosts : DEFAULT_CONFIG.hosts,
  );
  return {
    hosts,
    invalidHosts: invalid,
    pollSeconds: pick(source.poll_interval, POLL_INTERVALS, DEFAULT_CONFIG.poll_interval),
    filterWarningDays: pick(
      source.filter_warning_days,
      FILTER_WARNINGS,
      DEFAULT_CONFIG.filter_warning_days,
    ),
    co2Threshold: pick(source.co2_threshold, CO2_THRESHOLDS, DEFAULT_CONFIG.co2_threshold),
    language: LANGUAGES.includes(source.language) ? source.language : DEFAULT_CONFIG.language,
  };
}
