import { mkdir } from 'node:fs/promises';
import { resolve } from 'node:path';
import { loadConfig, validateConfig } from '../config.js';
import { launchErpBrowser } from './browser.js';
import { loginToErp } from './login.js';
import { navigateToTargetScreen } from './navigation.js';
import { createLogger } from '../utils/logger.js';

const config = loadConfig();
const logger = createLogger(config.logLevel);
let browser;
let page;

try {
  validateConfig(config, { requireErp: true });
  ({ browser, page } = await launchErpBrowser());
  await page.goto(config.erpUrl, { waitUntil: 'domcontentloaded' });
  await loginToErp(page, { username: config.cognitoUsername, password: config.cognitoPassword });
  await navigateToTargetScreen(page, config.erpUrl);
  logger.info('ERP login and operational-class screen check succeeded.');
} catch (error) {
  logger.error('ERP UI check failed.', { error: error.message });
  if (page) {
    try {
      const artifactDirectory = resolve('artifacts');
      await mkdir(artifactDirectory, { recursive: true });
      await page.screenshot({
        path: resolve(artifactDirectory, 'erp-ui-check-failure.png'),
        animations: 'disabled',
        mask: [page.locator('input'), page.getByRole('row')],
      });
    } catch (screenshotError) {
      logger.warn('Could not capture the masked ERP failure screenshot.', { error: screenshotError.message });
    }
  }
  process.exitCode = 1;
} finally {
  if (browser) await browser.close();
}
