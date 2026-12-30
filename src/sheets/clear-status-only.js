import { loadConfig, validateConfig } from '../config.js';
import { clearEndedStatusOnlyTeacherLinks } from './writer.js';

const config = loadConfig();

try {
  validateConfig(config, { requireSheets: true });
  const result = await clearEndedStatusOnlyTeacherLinks({
    spreadsheetId: config.spreadsheetId,
    sheetGid: config.sheetGid,
    serviceAccountJson: config.googleServiceAccount,
    dryRun: config.dryRun,
  });
  process.stdout.write(`${JSON.stringify(result)}\n`);
} catch (error) {
  process.stderr.write(`Could not clean status-only teacher links: ${error.message}\n`);
  process.exitCode = 1;
}
