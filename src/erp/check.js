import { mkdir } from 'node:fs/promises';
import { resolve } from 'node:path';
import { loadConfig, validateConfig } from '../config.js';
import { launchErpBrowser } from './browser.js';
import { openAuthenticatedTarget } from './session.js';
import { createLogger } from '../utils/logger.js';

const config = loadConfig();
const logger = createLogger(config.logLevel);
let browser;
let page;

try {
  validateConfig(config, { requireErp: true });
  ({ browser, page } = await launchErpBrowser());
  await openAuthenticatedTarget(page, config);
  logger.info('ERP login and operational-class screen check succeeded.');
} catch (error) {
  logger.error('ERP UI check failed.', { error: error.message });
  if (page) {
    try {
      const bodyText = await page.locator('body').innerText();
      const hasProfileDetails = /thông tin cá nhân|thông tin tài khoản|mã đăng ký telegram/iu.test(bodyText);
      if (!hasProfileDetails) {
        const artifactDirectory = resolve('artifacts');
        await mkdir(artifactDirectory, { recursive: true });
        await page.screenshot({
          path: resolve(artifactDirectory, 'erp-ui-check-failure.png'),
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
