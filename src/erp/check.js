import { mkdir } from 'node:fs/promises';
import { resolve } from 'node:path';
import { loadConfig, validateConfig } from '../config.js';
import { launchErpBrowser } from './browser.js';
import { loginToCognito, loginToErpApp, OtpRequiredError, submitCognitoOtp } from './login.js';
import { requestOtpViaTelegram } from './telegram-otp.js';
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
  try {
    await loginToCognito(page, { username: config.cognitoUsername, password: config.cognitoPassword });
  } catch (error) {
    if (!(error instanceof OtpRequiredError)) throw error;
    const code = await requestOtpViaTelegram({
      botToken: config.telegramBotToken,
      chatId: config.telegramChatId,
      waitSeconds: config.otpWaitSeconds,
    });
    await submitCognitoOtp(page, code);
  }
  await loginToErpApp(page, { username: config.erpUsername, password: config.erpPassword });
  await navigateToTargetScreen(page, config.erpUrl);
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
