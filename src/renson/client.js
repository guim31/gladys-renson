// -----------------------------------------------------------------------------
// HTTP client of the local REST API of a Renson Endura Delta unit, as used by
// the `renson-endura-delta` Python library (Home Assistant `renson`):
//
//   GET  /JSON/ModifiedItems?wsn=150324488709        every value of the unit
//   POST /JSON/Vars/<Name>?index0=0&index1=0&index2=0 { "Value": "<text>" }
//
// No authentication. Values are strings ("23.710419", "Auto Level3", "1").
// -----------------------------------------------------------------------------

import { addressOf } from '../config.js';

export const DATA_PATH = '/JSON/ModifiedItems?wsn=150324488709';
export const varPath = (name) =>
  `/JSON/Vars/${encodeURIComponent(name)}?index0=0&index1=0&index2=0`;

export const DEFAULT_TIMEOUT_MS = 8000;

/** A unit that does not answer, or answers something else than its API. */
export class RensonError extends Error {
  constructor(message, code) {
    super(message);
    this.name = 'RensonError';
    this.code = code;
  }
}

export class RensonClient {
  /**
   * @param {{ host: string, port: number }} address
   * @param {{ fetch?: typeof fetch, timeoutMs?: number }} [options]
   */
  constructor(
    address,
    { fetch: fetchImpl = globalThis.fetch, timeoutMs = DEFAULT_TIMEOUT_MS } = {},
  ) {
    this.address = address;
    this.fetch = fetchImpl;
    this.timeoutMs = timeoutMs;
    this.base = `http://${addressOf(address)}`;
  }

  async request(path, init = {}) {
    let response;
    try {
      response = await this.fetch(`${this.base}${path}`, {
        ...init,
        signal: AbortSignal.timeout(this.timeoutMs),
      });
    } catch (err) {
      const code = err?.cause?.code ?? err?.cause?.errors?.[0]?.code ?? err?.name;
      throw new RensonError(`${addressOf(this.address)} does not answer (${code})`, 'unreachable');
    }
    if (response.status !== 200) {
      await response.body?.cancel().catch(() => {});
      throw new RensonError(`${addressOf(this.address)} answered HTTP ${response.status}`, 'http');
    }
    return response;
  }

  /**
   * Every value the unit reports, by name. Only the first index of a name is
   * kept (the week program and the error list repeat names).
   * @returns {Promise<Map<string, string>>}
   */
  async readAll() {
    const response = await this.request(DATA_PATH);
    let body;
    try {
      body = await response.json();
    } catch {
      throw new RensonError(`${addressOf(this.address)} sent no JSON`, 'format');
    }
    if (!Array.isArray(body?.ModifiedItems)) {
      throw new RensonError(`${addressOf(this.address)} is not a Renson Endura Delta`, 'format');
    }
    return parseItems(body.ModifiedItems);
  }

  /** Write one variable, e.g. setVar('Manual level', 'Level3'). */
  async setVar(name, value) {
    const response = await this.request(varPath(name), {
      method: 'POST',
      body: JSON.stringify({ Value: String(value) }),
    });
    await response.body?.cancel().catch(() => {});
  }
}

/** ModifiedItems → Map(name → value of index [0, 0, 0]). */
export function parseItems(items) {
  const values = new Map();
  for (const item of items) {
    if (typeof item?.Name !== 'string' || values.has(item.Name)) {
      continue;
    }
    const index = Array.isArray(item.Index) ? item.Index : [0, 0, 0];
    if (index.some((part) => part !== 0)) {
      continue;
    }
    values.set(
      item.Name,
      item.Value === undefined || item.Value === null ? '' : String(item.Value),
    );
  }
  return values;
}
