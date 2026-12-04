// -----------------------------------------------------------------------------
// A fake Renson Endura Delta: the local REST API on a loopback HTTP server,
// answering the real response of the `renson-endura-delta` library tests
// (test/fixtures/renson, anonymized), and applying the writes the integration
// sends the way the unit shows them (Manual level → Current ventilation
// level, timer, filter counter).
//
// Also used by scripts/fake-renson.mjs, to try the integration without the
// hardware.
// -----------------------------------------------------------------------------

import { createServer } from 'node:http';
import { readFileSync } from 'node:fs';
import { DATA_PATH } from '../../src/renson/client.js';

export const FIXTURES = {
  CO2_IAQ: 'endura-delta-co2-iaq',
  BASIC: 'endura-delta-basic',
};

export function loadFixture(name) {
  return JSON.parse(
    readFileSync(new URL(`../fixtures/renson/${name}.json`, import.meta.url), 'utf8'),
  );
}

// The variables the integration writes, and the only ones the fake accepts.
const WRITABLE = new Set(['Manual level', 'Ventilation timer', 'Filter remaining time']);

export class FakeRenson {
  constructor(fixture = FIXTURES.CO2_IAQ) {
    this.items = loadFixture(fixture).ModifiedItems;
    /** @type {Array<{ method: string, path: string, body: string }>} */
    this.requests = [];
    // `down`: connections are dropped; `status`: answer this HTTP status.
    this.down = false;
    this.status = 200;
    // Milliseconds before the answer to a read (a slow unit).
    this.readDelayMs = 0;
    // The level of the week program, shown when the unit is in auto.
    this.programLevel = 3;
    this.sockets = new Set();
    this.server = createServer((req, res) => this.handle(req, res));
    this.server.on('connection', (socket) => {
      this.sockets.add(socket);
      socket.on('close', () => this.sockets.delete(socket));
    });
  }

  async start(port = 0, host = '127.0.0.1') {
    await new Promise((resolve) => this.server.listen(port, host, resolve));
    this.port = this.server.address().port;
    this.host = host;
    return this;
  }

  /** The configuration text of this fake ("127.0.0.1:41234"). */
  get address() {
    return `${this.host}:${this.port}`;
  }

  async close() {
    for (const socket of this.sockets) {
      socket.destroy();
    }
    await new Promise((resolve) => this.server.close(resolve));
  }

  get(name) {
    return this.items.find((item) => item.Name === name && item.Index.every((i) => i === 0))?.Value;
  }

  set(name, value) {
    const item = this.items.find((entry) => entry.Name === name && entry.Index.every((i) => !i));
    if (item) {
      item.Value = String(value);
    } else {
      this.items.push({ Name: name, Index: [0, 0, 0], Value: String(value) });
    }
  }

  handle(req, res) {
    if (this.down) {
      req.socket.destroy();
      return;
    }
    let body = '';
    req.on('data', (chunk) => {
      body += chunk;
    });
    req.on('end', () => {
      this.requests.push({ method: req.method, path: req.url, body });
      if (this.status !== 200) {
        res.writeHead(this.status).end('error');
        return;
      }
      if (req.method === 'GET' && req.url === DATA_PATH) {
        // The answer is what the unit holds when the request arrives.
        const body = JSON.stringify({ ModifiedItems: this.items });
        setTimeout(() => {
          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(body);
        }, this.readDelayMs);
        return;
      }
      const match = req.url.match(/^\/JSON\/Vars\/([^?]+)\?index0=0&index1=0&index2=0$/);
      const name = match ? decodeURIComponent(match[1]) : null;
      if (req.method === 'POST' && WRITABLE.has(name)) {
        let value;
        try {
          value = JSON.parse(body).Value;
        } catch {
          res.writeHead(400).end();
          return;
        }
        this.apply(name, String(value));
        res.writeHead(200).end();
        return;
      }
      res.writeHead(404).end();
    });
  }

  apply(name, value) {
    this.set(name, value);
    if (name === 'Manual level') {
      this.set(
        'Current ventilation level',
        value === 'Off'
          ? `Auto Level${this.programLevel}`
          : value.startsWith('Level')
            ? `Manual ${value}`
            : value,
      );
    } else if (name === 'Ventilation timer') {
      const level = value.split(' ').pop();
      this.set('Current ventilation level', `Timer ${level}`);
    }
  }
}
