import { mkdir } from 'node:fs/promises';
import { resolve } from 'node:path';
import { loadConfig, validateConfig } from '../config.js';
import { readClassRows } from '../sheets/reader.js';
import { launchErpBrowser } from './browser.js';
import { openAuthenticatedTarget } from './session.js';
import { syncClassLinks } from '../services/sync.js';
import { createLogger } from '../utils/logger.js';

const config = loadConfig();
const logger = createLogger(config.logLevel);
let browser;
let page;

try {
  validateConfig(config, { requireErp: true, requireSheets: true });
  const records = await readClassRows({
    spreadsheetId: config.spreadsheetId,
    sheetGid: config.sheetGid,
    serviceAccountJson: config.googleServiceAccount,
  });
  logger.info('Sheet class rows loaded.', { classCount: records.length });

  ({ browser, page } = await launchErpBrowser());
  await openAuthenticatedTarget(page, config);
  const summary = await syncClassLinks({ page, records, config, logger });
  logger.info('Daily ERP link synchronization completed.', summary);
  if (summary.failed) process.exitCode = 1;
} catch (error) {
  logger.error('Daily ERP link synchronization failed.', { error: error.message });
  if (page) {
    try {
      const bodyText = await page.locator('body').innerText();
      const hasProfileDetails = /thông tin cá nhân|thông tin tài khoản|mã đăng ký telegram/iu.test(bodyText);
      if (!hasProfileDetails) {
        const artifactDirectory = resolve('artifacts');
        await mkdir(artifactDirectory, { recursive: true });
        await page.screenshot({
          path: resolve(artifactDirectory, 'erp-daily-sync-failure.png'),
          animations: 'disabled',
          mask: [page.locator('input'), page.getByRole('row')],
        });
      } else {
        logger.info('Skipped failure screenshot because the current page contains ERP profile details.');
      }
    } catch (screenshotError) {
      logger.warn('Could not capture the masked ERP failure screenshot.', { error: screenshotError.message });
    }
  }
  process.exitCode = 1;
} finally {
  if (browser) await browser.close();
}
