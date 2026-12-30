// -----------------------------------------------------------------------------
// Wiring of the SDK handlers, kept apart from index.js so the tests can run it
// against the SDK's fake Gladys.
// -----------------------------------------------------------------------------

import { randomUUID } from 'node:crypto';
import { createLogger } from '@gladysassistant/integration-sdk';
import { localBaseUrl, normalizeConfig } from './config.js';
import { parseEntries } from './glucose.js';
import { fetchLocalReadings } from './localSource.js';
import { GlucoseTracker, WIDGET_KEY, buildDevice, deviceIds } from './sensor.js';
import { TransportReporter } from './transport.js';
import { buildWidget } from './widget.js';

const logger = createLogger({ name: 'app' });

export const WEBHOOK_KEY = 'nightscout';

// Entry type of the test message: parseEntries drops any type but "sgv", so a
// test can never be taken for a glucose value.
const TEST_ENTRY_TYPE = 'gladys-test';
// Whole round trip of the test, below the action's timeout_seconds.
const TEST_TIMEOUT_MS = 12_000;

const NO_WEBHOOK_MESSAGE = {
  en: 'Gladys Plus webhooks are not enabled: paste your Gladys Plus Open API key in the "Gladys Plus webhooks" block, save, then click again. The local mode works without it.',
  fr: 'Les webhooks Gladys Plus ne sont pas activés : collez votre clé Open API Gladys Plus dans le bloc « Webhooks Gladys Plus », enregistrez puis recliquez. Le mode local fonctionne sans.',
};

/**
 * URL to paste in GlucoDataHandler. GlucoDataHandler appends
 * "/api/v1/entries" to the URL it is given: ending it with a query parameter
 * makes that suffix a harmless query value instead of a path Gladys Plus does
 * not know.
 */
export function uploadUrlFor(webhookUrl) {
  return `${webhookUrl}${webhookUrl.includes('?') ? '&' : '?'}gdh=`;
}

export function registerHandlers(
  gladys,
  { storage, fetchImpl = fetch, now, testTimeoutMs = TEST_TIMEOUT_MS } = {},
) {
  let config = normalizeConfig();
  const tracker = new GlucoseTracker(gladys, storage, now);
  const transport = new TransportReporter(gladys, tracker);
  let lastLocalError = null;
  // When the phone last sent values through Gladys Plus, since this start.
  let lastUpload = null;
  // The running Gladys Plus test: { id, resolve }.
  let pendingTest = null;

  const publishDevices = () => gladys.publishDiscoveredDevices([buildDevice(gladys)]);

  // Every read of the phone goes through here, so the badge knows its outcome.
  async function queryPhone() {
    const askedConfig = config;
    try {
      const readings = await fetchLocalReadings(askedConfig, fetchImpl);
      if (askedConfig === config) transport.phoneAnswered();
      return readings;
    } catch (err) {
      if (err.answered && askedConfig === config) transport.phoneAnswered({ refused: true });
      throw err;
    }
  }

  async function readLocal() {
    if (!localBaseUrl(config)) return 0;
    try {
      const readings = await queryPhone();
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
    await transport.publish(config, { force: true });
  });

  gladys.onPoll(async (device) => {
    if (device.external_id !== deviceIds(gladys).device) return;
    await readLocal();
    await tracker.checkStale(config);
    await transport.publish(config);
  });

  gladys.onWebhook(WEBHOOK_KEY, async ({ method, body }) => {
    if (method && method.toUpperCase() !== 'POST') return;
    if (pendingTest) {
      const text = typeof body === 'string' ? body : JSON.stringify(body ?? '');
      if (text.includes(pendingTest.id)) {
        pendingTest.resolve(true);
        return;
      }
    }
    const readings = parseEntries(body);
    if (readings.length > 0) {
      lastUpload = tracker.now();
      transport.uploadReceived(readings);
    }
    await tracker.ingest(readings, config, 'gladys-plus');
    await transport.publish(config);
  });

  gladys.onWidgetGet(WIDGET_KEY, async ({ settings }) =>
    buildWidget(gladys, await tracker.load(), settings, tracker.now()),
  );

  gladys.onWebhookUpdated(() => reportStatus());

  async function getUploadUrl() {
    const { available, webhooks } = await gladys.getWebhooks();
    const hook = webhooks?.find((w) => w.key === WEBHOOK_KEY);
    return available && hook ? uploadUrlFor(hook.url) : null;
  }

  gladys.onAction('show_setup', async () => {
    const url = await getUploadUrl();
    if (!url) return NO_WEBHOOK_MESSAGE;
    // The URL comes last, so nothing can be copied after it by mistake.
    return {
      en: `In GlucoDataHandler: Settings, Transfer values, Nightscout upload. Enable it, leave the API secret and the access token empty, and paste this whole address (up to ?gdh= included, keep it secret) in the Nightscout URL: ${url}`,
      fr: `Dans GlucoDataHandler : Paramètres, Transférer les valeurs, Téléversement Nightscout. Activez-le, laissez « API secret » et « Token d'accès » vides, et collez toute cette adresse (jusqu'à ?gdh= compris, gardez-la secrète) dans « URL Nightscout » : ${url}`,
    };
  });

  // Takes the same road as the phone: the public URL, Gladys Plus, then back
  // here through the webhook handler. Resolves to null when it works, or to
  // the reason of the failure. The URL holds the user's key: never show it.
  async function pingGladysPlus(url) {
    const id = randomUUID();
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), testTimeoutMs);
    const { signal } = controller;
    const received = new Promise((resolve) => {
      pendingTest = { id, resolve };
      signal.addEventListener('abort', () => resolve(false), { once: true });
    });
    try {
      const response = await fetchImpl(`${url}/api/v1/entries`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify([{ type: TEST_ENTRY_TYPE, id }]),
        signal,
      });
      if (!response.ok) return { status: response.status };
      return (await received) ? null : { lost: true };
    } catch {
      return { unreachable: true };
    } finally {
      clearTimeout(timer);
      if (pendingTest?.id === id) pendingTest = null;
    }
  }

  gladys.onAction('test_plus', async () => {
    const url = await getUploadUrl();
    if (!url) return NO_WEBHOOK_MESSAGE;
    const failure = await pingGladysPlus(url);
    if (failure?.status) {
      return {
        en: `Gladys Plus refused the test (HTTP ${failure.status}). Check your Open API key in the "Gladys Plus webhooks" block.`,
        fr: `Gladys Plus a refusé le test (HTTP ${failure.status}). Vérifiez votre clé Open API dans le bloc « Webhooks Gladys Plus ».`,
      };
    }
    if (failure?.unreachable) {
      return {
        en: 'Gladys Plus did not answer. Check the Internet connection of Gladys, then try again.',
        fr: 'Gladys Plus ne répond pas. Vérifiez la connexion Internet de Gladys, puis réessayez.',
      };
    }
    if (failure) {
      return {
        en: 'Gladys Plus accepted the test, but it never came back to Gladys. Check that Gladys is connected to Gladys Plus, then try again.',
        fr: "Gladys Plus a accepté le test, mais il n'est pas revenu jusqu'à Gladys. Vérifiez que Gladys est bien connectée à Gladys Plus, puis réessayez.",
      };
    }
    if (lastUpload === null) {
      return {
        en: 'Gladys Plus works, but the phone has not sent any value since the integration started. Wait 5 minutes and test again. If nothing comes, check in GlucoDataHandler that the Nightscout upload is enabled and that its URL ends with ?gdh=.',
        fr: "Gladys Plus fonctionne, mais le téléphone n'a encore rien envoyé depuis le démarrage de l'intégration. Attendez 5 minutes et refaites le test. Si rien n'arrive, vérifiez dans GlucoDataHandler que le téléversement Nightscout est activé et que son URL se termine par ?gdh=.",
      };
    }
    const minutes = Math.round((tracker.now() - lastUpload) / 60000);
    return {
      en: `Gladys Plus works. Last upload received from the phone: ${minutes} min ago.`,
      fr: `Gladys Plus fonctionne. Dernier envoi reçu du téléphone : il y a ${minutes} min.`,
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
      const readings = await queryPhone();
      const latest = readings[readings.length - 1];
      if (!latest) {
        return {
          en: 'The phone answered, but GlucoDataHandler has no value yet.',
          fr: "Le téléphone répond, mais GlucoDataHandler n'a pas encore de valeur.",
        };
      }
      const added = await tracker.ingest(readings, config, 'local');
      const minutes = Math.round((tracker.now() - latest.date) / 60000);
      return {
        en: `Connected: ${latest.sgv} mg/dL, ${minutes} min ago (${added > 0 ? 'new value saved in Gladys' : 'Gladys already had it'}).`,
        fr: `Connecté : ${latest.sgv} mg/dL, il y a ${minutes} min (${added > 0 ? 'nouvelle valeur enregistrée dans Gladys' : "Gladys l'avait déjà"}).`,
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
    // The last answer came from the previous address or secret.
    transport.forgetPhone();
    await reportStatus();
  });

  gladys.on('connected', async () => {
    try {
      config = normalizeConfig(await gladys.getConfig());
      await publishDevices();
      await reportStatus();
      await tracker.republish().catch((err) => logger.debug(`Republish skipped: ${err.message}`));
      await readLocal();
      await transport.publish(config, { force: true });
    } catch (err) {
      logger.error('Post-connection initialization failed', err);
    }
  });

  return { tracker, getConfig: () => config };
}
