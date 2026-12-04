# Changelog

All notable changes to this integration are documented in this file. The format
follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and the project
uses [semantic versioning](https://semver.org/).

Describe each change under `## [Unreleased]` as you make it. The Release
workflow moves that section under the version it ships, and the section becomes
the notes of the version's GitHub Release.

## [Unreleased]

## [1.0.0] - 2026-12-04

### Added

- Renson Endura Delta ventilation units on the local network, through their local API: CO2, air quality
  (IAQ), humidity, indoor and outdoor temperatures, filter life (percent and days), bypass and frost
  protection.
- Ventilation level (holiday, 1 to 4) and ventilation mode (auto program, manual, Breeze, holiday),
  controllable from Gladys and scenes.
- Scene triggers "Filter to replace" and "CO2 too high", with the warning and the threshold in the
  configuration.
- Scene actions "Ventilate for a while" (a level for some minutes, through the unit's timer) and "Reset the
  filter counter".
- Dashboard widget "Renson ventilation", with one-tap Program, Breeze, Boost and Filter replaced buttons.
- "Check the units" button in the configuration.
- Documentation in English, French, German and Spanish.

[Unreleased]: https://github.com/guim31/gladys-renson/compare/v1.0.0...HEAD
[1.0.0]: https://github.com/guim31/gladys-renson/releases/tag/v1.0.0
