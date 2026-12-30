# GlucoDataHandler for Gladys Assistant

Unofficial [Gladys Assistant](https://gladysassistant.com) external
integration that brings the glucose readings of
[GlucoDataHandler](https://github.com/pachi81/GlucoDataHandler) (and so of
CamAPS FX, through its notification) into Gladys.

**Not a medical device.** Never use it to make treatment decisions.

- **Local mode**: Gladys reads GlucoDataHandler's xDrip+-compatible local web
  server (`http://<phone>:17580/sgv.json`) every minute, over the home Wi-Fi.
- **Gladys Plus mode**: GlucoDataHandler's Nightscout upload posts to a
  Gladys Plus webhook, from anywhere.

User documentation: [docs/fr.md](docs/fr.md), [docs/en.md](docs/en.md).

## Development

```bash
npm install
npm test
npm run lint
npm run format:check
npx github:GladysAssistant/integration-store .   # store admission checks
```

```
index.js            SDK bootstrap
src/app.js          handlers: poll, webhook, actions, config
src/sensor.js       the Glycémie device and the reading tracker
src/transport.js    the Local / Cloud badge of the device
src/glucose.js      pure parsing and classification helpers
src/localSource.js  local web server client
src/config.js       defaults and normalization
```

Built from the official
[integration template](https://github.com/GladysAssistant/integration-template-js).
Releases: Actions → Release (see `.github/workflows/release.yml`).

## License

Apache-2.0
