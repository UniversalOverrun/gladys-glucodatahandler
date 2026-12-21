// Entry point: create the SDK client, wire the handlers, connect.
// The SDK reads GLADYS_HOST_API_URL, GLADYS_INTEGRATION_TOKEN and
// GLADYS_INTEGRATION_SELECTOR, provided by the Gladys supervisor.

import { GladysIntegration, logger } from '@gladysassistant/integration-sdk';
import { registerHandlers } from './src/app.js';
import { fileStorage } from './src/sensor.js';

const gladys = new GladysIntegration();
registerHandlers(gladys, { storage: fileStorage('/data/state.json') });

gladys.handleShutdown((signal) => logger.info(`Received ${signal}, stopping`));

logger.info('Starting the glucose integration...');
gladys.connect().catch((err) => {
  logger.error('Initial connection failed', err);
  process.exit(1);
});
