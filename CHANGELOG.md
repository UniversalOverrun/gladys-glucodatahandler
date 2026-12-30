# Changelog

All notable changes to this integration are documented in this file. The format
follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and the project
uses [semantic versioning](https://semver.org/).

## [Unreleased]

## [0.3.0] - 2026-12-30

### Added

- Local / Cloud / Unreachable badge on the Glycémie device, with a "degraded"
  mark and its reason when the phone answers over Wi-Fi without giving a recent
  value.

### Changed

- The integration declares its `local` and `cloud` transports (home Wi-Fi and
  Gladys Plus webhook), so the catalog's Local and Cloud filters now list it.

## [0.2.0] - 2026-12-22

### Added

- "Glucose" dashboard widget: latest value, trend arrow, change over 5 minutes
  and history chart.
- "Test the Gladys Plus mode" button: checks the whole path through Gladys
  Plus without adding a glucose value, and tells when the phone last sent one.

### Changed

- The Configuration screen says step by step what to enter in GlucoDataHandler,
  and which of the two displayed addresses to copy.
- The documentation explains why the Discovery tab shows "Unknown" features.
- The local test button is now named "Test the local mode and fetch the glucose
  now", and says whether a new value was saved.

## [0.1.3] - 2026-12-22

### Security

- Updated `ws`, the library that connects the integration to Gladys, to fix a
  memory exhaustion vulnerability (GHSA-37g9-w4hg-h9qr).

## [0.1.2] - 2026-12-21

### Added

- A catalog cover image.

## [0.1.1] - 2026-12-21

### Added

- Glucose device: value, delta, trend (text and -3..+3), level (-2..+2) and
  data lost flag.
- Local mode: reads GlucoDataHandler's local web server over the home network.
- Gladys Plus mode: receives GlucoDataHandler's Nightscout upload through a
  Gladys Plus webhook.
- "Glucose level changed" scene trigger.

### Fixed

- The values stayed empty after adding the device: the readings received
  before the device existed were dropped by Gladys and not sent again. The
  last values are now published as soon as the device is added, and on every
  reconnection.

[Unreleased]: https://github.com/UniversalOverrun/gladys-glucodatahandler/compare/v0.3.0...HEAD
[0.3.0]: https://github.com/UniversalOverrun/gladys-glucodatahandler/compare/v0.2.0...v0.3.0
[0.2.0]: https://github.com/UniversalOverrun/gladys-glucodatahandler/compare/v0.1.3...v0.2.0
[0.1.3]: https://github.com/UniversalOverrun/gladys-glucodatahandler/compare/v0.1.2...v0.1.3
[0.1.2]: https://github.com/UniversalOverrun/gladys-glucodatahandler/compare/v0.1.1...v0.1.2
[0.1.1]: https://github.com/UniversalOverrun/gladys-glucodatahandler/releases/tag/v0.1.1
