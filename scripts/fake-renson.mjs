// -----------------------------------------------------------------------------
// Runs the fake Renson Endura Delta of the tests (test/helpers/fakeRenson.js)
// as a server, to try the integration without the hardware:
//
//   node scripts/fake-renson.mjs [port] [host] [fixture]
//
// then enter "<host>:<port>" as the address of the unit. Default:
// 127.0.0.1:8080, the real answer with the CO2 and IAQ sensors.
// -----------------------------------------------------------------------------

import { FIXTURES, FakeRenson } from '../test/helpers/fakeRenson.js';

const [port = '8080', host = '127.0.0.1', fixture = FIXTURES.CO2_IAQ] = process.argv.slice(2);
const unit = await new FakeRenson(fixture).start(Number(port), host);
console.log(`Fake Renson Endura Delta on http://${unit.address} (${fixture})`);

const stop = () => unit.close().then(() => process.exit(0));
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
