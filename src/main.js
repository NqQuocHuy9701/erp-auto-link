import { loadConfig } from './config.js';
import { createLogger } from './utils/logger.js';

const config = loadConfig();
const logger = createLogger(config.logLevel);

logger.info('ERP Auto Link Agent foundation is ready.', {
  phase: 2,
  dryRun: config.dryRun,
  spreadsheetIdConfigured: Boolean(config.spreadsheetId),
  sheetGidConfigured: Boolean(config.sheetGid),
});
logger.info('Google Sheets modules are configured; live access requires service account credentials.');
