// -----------------------------------------------------------------------------
// Wiring of the SDK handlers, kept apart from index.js so the tests can run it
// against the SDK's fake Gladys.
// -----------------------------------------------------------------------------

import { createLogger } from '@gladysassistant/integration-sdk';
import { localBaseUrl, normalizeConfig } from './config.js';
import { parseEntries } from './glucose.js';
import { fetchLocalReadings } from './localSource.js';
import { GlucoseTracker, buildDevice, deviceIds } from './sensor.js';

const logger = createLogger({ name: 'app' });

export const WEBHOOK_KEY = 'nightscout';

/**
 * URL to paste in GlucoDataHandler. GlucoDataHandler appends
 * "/api/v1/entries" to the URL it is given: ending it with a query parameter
 * makes that suffix a harmless query value instead of a path Gladys Plus does
 * not know.
 */
export function uploadUrlFor(webhookUrl) {
  return `${webhookUrl}${webhookUrl.includes('?') ? '&' : '?'}gdh=`;
}

export function registerHandlers(gladys, { storage, fetchImpl = fetch, now } = {}) {
  let config = normalizeConfig();
  const tracker = new GlucoseTracker(gladys, storage, now);
  let lastLocalError = null;

  const publishDevices = () => gladys.publishDiscoveredDevices([buildDevice(gladys)]);

  async function readLocal() {
    if (!localBaseUrl(config)) return 0;
    try {
      const readings = await fetchLocalReadings(config, fetchImpl);
      lastLocalError = null;
      return await tracker.ingest(readings, config, 'local');
    } catch (err) {
      // Expected whenever the phone is away from home: debug level only.
      if (lastLocalError !== err.message) logger.debug(`Local read failed: ${err.message}`);
      lastLocalError = err.message;
      return 0;
    }
  }

  async function reportStatus() {
    const { available } = await gladys.getWebhooks().catch(() => ({ available: false }));
    if (!available && !localBaseUrl(config)) {
      await gladys.setConnectionStatus(false, {
        en: 'Set up Gladys Plus webhooks or the phone address (see the documentation).',
        fr: "Configurez le webhook Gladys Plus ou l'adresse du téléphone (voir la documentation).",
      });
      return;
    }
    await gladys.setConnectionStatus(true);
  }

  gladys.onScanRequest(publishDevices);

  // States published before the user added the device were dropped by Gladys:
  // send the last known values as soon as it exists.
  gladys.onDeviceCreated(async (device) => {
    if (device.external_id !== deviceIds(gladys).device) return;
    await tracker.republish();
    await readLocal();
  });

  gladys.onPoll(async (device) => {
    if (device.external_id !== deviceIds(gladys).device) return;
    await readLocal();
    await tracker.checkStale(config);
  });

  gladys.onWebhook(WEBHOOK_KEY, async ({ method, body }) => {
    if (method && method.toUpperCase() !== 'POST') return;
    const readings = parseEntries(body);
    await tracker.ingest(readings, config, 'gladys-plus');
  });

  gladys.onWebhookUpdated(() => reportStatus());

  gladys.onAction('show_setup', async () => {
    const { available, webhooks } = await gladys.getWebhooks();
    const hook = webhooks?.find((w) => w.key === WEBHOOK_KEY);
    if (!available || !hook) {
      return {
        en: 'Gladys Plus webhooks are not enabled: paste your Gladys Plus Open API key in the "Gladys Plus webhooks" block, save, then click again. The local mode works without it.',
        fr: 'Les webhooks Gladys Plus ne sont pas activés : collez votre clé Open API Gladys Plus dans le bloc « Webhooks Gladys Plus », enregistrez puis recliquez. Le mode local fonctionne sans.',
      };
    }
    const url = uploadUrlFor(hook.url);
    return {
      en: `In GlucoDataHandler, Nightscout upload, paste this URL (keep it secret): ${url}`,
      fr: `Dans GlucoDataHandler, envoi Nightscout, collez cette adresse (gardez-la secrète) : ${url}`,
    };
  });

  gladys.onAction('test_local', async () => {
    if (!localBaseUrl(config)) {
      return {
        en: 'Fill in the phone address first, then save.',
        fr: "Renseignez d'abord l'adresse du téléphone, puis enregistrez.",
      };
    }
    try {
      const readings = await fetchLocalReadings(config, fetchImpl);
      const latest = readings[readings.length - 1];
      if (!latest) {
        return {
          en: 'The phone answered, but GlucoDataHandler has no value yet.',
          fr: "Le téléphone répond, mais GlucoDataHandler n'a pas encore de valeur.",
        };
      }
      await tracker.ingest(readings, config, 'local');
      const minutes = Math.round((Date.now() - latest.date) / 60000);
      return {
        en: `Connected: ${latest.sgv} mg/dL, ${minutes} min ago.`,
        fr: `Connecté : ${latest.sgv} mg/dL, il y a ${minutes} min.`,
      };
    } catch (err) {
      return {
        en: `The phone did not answer (${err.message}). Check the address, that the phone is on the home Wi-Fi and that "Local web server" and "Open web server" are enabled in GlucoDataHandler.`,
        fr: `Le téléphone ne répond pas (${err.message}). Vérifiez l'adresse, que le téléphone est sur le Wi-Fi de la maison et que « Serveur web local » et « Ouvrir le serveur web » sont activés dans GlucoDataHandler.`,
      };
    }
  });

  gladys.onConfigUpdated(async (newConfig) => {
    config = normalizeConfig(newConfig);
    lastLocalError = null;
    await reportStatus();
  });

  gladys.on('connected', async () => {
    try {
      config = normalizeConfig(await gladys.getConfig());
      await publishDevices();
      await reportStatus();
      await tracker.republish().catch((err) => logger.debug(`Republish skipped: ${err.message}`));
      await readLocal();
    } catch (err) {
      logger.error('Post-connection initialization failed', err);
    }
  });

  return { tracker, getConfig: () => config };
}
