import { loadConfig, validateConfig } from '../config.js';
import { readClassRows } from './reader.js';
import { createLogger } from '../utils/logger.js';

const config = loadConfig();
const logger = createLogger(config.logLevel);

try {
  validateConfig(config, { requireSheets: true });
  const rows = await readClassRows({
    spreadsheetId: config.spreadsheetId,
    sheetGid: config.sheetGid,
    serviceAccountJson: config.googleServiceAccount,
  });
  logger.info('Google Sheets read completed in DRY_RUN; no cells were changed.', {
    sheetGid: config.sheetGid,
    rowsWithClassCode: rows.length,
  });
  for (const row of rows) {
    logger.info('Sheet row loaded.', {
      rowNumber: row.rowNumber,
      classCode: row.classCode,
      classTimeSlots: row.classTimeSlots,
    });
  }
} catch (error) {
  logger.error('Google Sheets DRY_RUN failed.', { error: error.message });
  process.exitCode = 1;
}
