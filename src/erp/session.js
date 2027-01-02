import { loginToCognito, loginToErpApp, OtpRequiredError, submitCognitoOtp } from './login.js';
import { requestOtpViaTelegram } from './telegram-otp.js';
import { navigateToTargetScreen } from './navigation.js';

export async function openAuthenticatedTarget(page, config) {
  await page.goto(config.erpUrl, { waitUntil: 'domcontentloaded' });
  if (new URL(page.url()).hostname.includes('amazoncognito.com')) {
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
