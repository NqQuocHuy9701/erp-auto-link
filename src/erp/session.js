import { loginToCognito, loginToErpApp, OtpRequiredError, submitCognitoOtp } from './login.js';
import { requestOtpViaTelegram } from './telegram-otp.js';
import { navigateToTargetScreen } from './navigation.js';

export function isCognitoUrl(url) {
  try {
    return new URL(url).hostname.includes('amazoncognito.com');
  } catch {
    return false;
  }
}

export async function waitForInitialAuthScreen(page, { timeoutMs = 15_000, pollIntervalMs = 250, settleMs = 300 } = {}) {
  const erpSearchInput = page.getByPlaceholder(/tìm kiếm theo class code/i);
  const passwordInput = page.locator('input[type="password"]:visible').first();
  const deadline = Date.now() + timeoutMs;

  while (Date.now() < deadline) {
    if (isCognitoUrl(page.url())) return 'cognito';
    if (await erpSearchInput.isVisible().catch(() => false)) return 'target';
    if (await passwordInput.isVisible().catch(() => false)) {
      if (settleMs > 0) await page.waitForTimeout(settleMs);
      if (isCognitoUrl(page.url())) return 'cognito';
      return 'erp-login';
    }
    await page.waitForTimeout(pollIntervalMs);
  }
  return isCognitoUrl(page.url()) ? 'cognito' : 'unknown';
}

export async function openAuthenticatedTarget(page, config) {
  await page.goto(config.erpUrl, { waitUntil: 'domcontentloaded' });
  const initialScreen = await waitForInitialAuthScreen(page);
  if (initialScreen === 'cognito' || isCognitoUrl(page.url())) {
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
  }
  await loginToErpApp(page, { username: config.erpUsername, password: config.erpPassword });
  await navigateToTargetScreen(page, config.erpUrl);
}
