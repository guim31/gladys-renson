# Renson Endura Delta for Gladys Assistant

A [Gladys Assistant](https://gladysassistant.com) integration for the **Renson Endura Delta** heat-recovery
ventilation units, through the **local REST API of the unit**: no Renson account, no cloud.

> **Developed without the hardware: feedback welcome.** Everything was built from the
> [renson-endura-delta](https://github.com/jimmyd-be/Renson-endura-delta-library) library used by Home
> Assistant, and tested against a simulated unit answering the real response recorded in its tests
> (`test/helpers/fakeRenson.js`). Please report what your unit does in the
> [issues](https://github.com/guim31/gladys-renson/issues).
>
> Not affiliated with, endorsed by or connected to Renson. Renson and Endura are trademarks of Renson.

## Features

One Gladys device per unit, keyed on its MAC address:

- **Air quality**: CO2 and IAQ (ppm, when the unit has the sensor options), humidity, indoor (extract air)
  and outdoor temperatures.
- **Controls**: ventilation level (0 = holiday, 1 to 4) and ventilation mode (auto program, manual, Breeze,
  holiday).
- **Filter**: life left in percent and in days; bypass open; frost protection.
- **Scene triggers**: _Filter to replace_ (once per filter, at a configurable warning) and _CO2 too high_
  (crossing a configurable threshold, with a 100 ppm hysteresis).
- **Scene actions**: _Ventilate for a while_ (a level for N minutes, through the unit's own timer) and _Reset
  the filter counter_.
- **Dashboard widget**: mode, level, timer, filter, bypass, and one-tap Program, Breeze, Boost and (optional)
  Filter replaced buttons.
- Four languages: English, French, German, Spanish.

## Requirements

- Gladys Assistant **5.1.0** or later.
- A Renson Endura Delta on the same network as Gladys (Ethernet or the Renson Wi-Fi module), with a fixed IP
  address.

## Installation

In Gladys: **Integrations → Install from GitHub**, `https://github.com/guim31/gladys-renson` (or install it
from the store once listed). Then, in its **Configuration** tab, enter the IP address of the unit, save, and
add the device from the **Discovery** tab. Full guide: [English](docs/en.md), [Français](docs/fr.md),
[Deutsch](docs/de.md), [Español](docs/es.md).

## How it works

- `src/renson/client.js`: `GET /JSON/ModifiedItems?wsn=150324488709` reads every value of the unit;
  `POST /JSON/Vars/<Name>?index0=0&index1=0&index2=0` with `{"Value": "…"}` writes one (`Manual level`,
  `Ventilation timer`, `Filter remaining time`), as the library does.
- `src/renson/unit.js`: the fields and their formats (`Auto Level3`, `30 min Level4`, the sensor options in
  `Device type`).
- `src/hub.js`: reading timer, Gladys states (deduplicated, heartbeat), unreachable detection, triggers,
  commands (each followed by a read of the unit).

Gladys never polls the devices (`should_poll: false`, see GladysAssistant/Gladys#3198): the container reads
them itself, every 30 s by default (10 to 60 s), like Home Assistant.

## Checked, and what was not

Checked here: the unit and end-to-end tests (`npm test`) against the SDK's fake Gladys and a fake unit over
real HTTP; the Docker image built and run with the Gladys sandbox constraints (read-only, no capabilities,
256 MB), reading and driving the fake unit from another container on a bridge network.

Not checked: a real unit. The write format comes from the library; the side effects of the writes on the
unit's other values (current level, timer) are assumed from the field names: in particular that the
`Ventilation timer` text goes back to `0 min` at the end of a boost (the widget stops showing a boost started
from Gladys at its end time anyway).

## Limitations

- Local network only, no discovery: enter the IP addresses.
- The week program, Breeze settings, day and night times and pollution settings stay in the Renson app.
- The local API of the unit has no authentication: anyone on your network can reach it.

## Development

```bash
npm ci
npm run format:check
npm run lint
npm test
node scripts/fake-renson.mjs 8080   # a fake unit on 127.0.0.1:8080, to try the integration
```

Releases go through **Actions → Release** (see `CLAUDE.md`).

## Credits

- [renson-endura-delta](https://github.com/jimmyd-be/Renson-endura-delta-library) by jimmyd-be (MIT): the API,
  its formats, and the real response used as fixture (anonymized).
- The Home Assistant [`renson`](https://www.home-assistant.io/integrations/renson/) integration (Apache 2.0):
  the choice of values and the level mapping.

## License

[Apache-2.0](LICENSE)
