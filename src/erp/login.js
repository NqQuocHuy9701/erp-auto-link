export class HumanInterventionRequiredError extends Error {
  constructor(message) {
    super(message);
    this.name = 'HumanInterventionRequiredError';
  }
}

export class OtpRequiredError extends Error {
  constructor(message = 'ERP requires a one-time code.') {
    super(message);
    this.name = 'OtpRequiredError';
  }
}

const captchaText = /captcha|mã\s*xác minh hình ảnh/iu;
const otpText = /verification code|one[- ]time (password|code)|authenticator code|security code|\bmfa\b|mã\s*(otp|xác minh|xác thực)/iu;

async function fieldByLabelOrType(labelLocator, typeLocator, fieldName) {
  await Promise.any([
    labelLocator.first().waitFor({ state: 'visible', timeout: 15_000 }),
    typeLocator.first().waitFor({ state: 'visible', timeout: 15_000 }),
  ]).catch(() => {});
  const labeledCount = await labelLocator.count();
  if (labeledCount === 1) return labelLocator;
  const typedCount = await typeLocator.count();
  if (typedCount === 1) return typeLocator;
  throw new Error(`Could not uniquely identify the ERP ${fieldName} field after waiting for the sign-in form (label matches: ${labeledCount}, visible input matches: ${typedCount}).`);
}

export async function loginToErp(page, { username, password }) {
  if (!username || !password) throw new Error('ERP_USERNAME and ERP_PASSWORD are required.');
  const usernameInput = await fieldByLabelOrType(
    page.getByLabel(/tên đăng nhập|username/i),
    page.locator('input[type="text"]:visible, input[type="email"]:visible, input:not([type]):visible'),
    'username',
  );
  const passwordInput = await fieldByLabelOrType(
    page.getByLabel(/mật khẩu|password/i),
    page.locator('input[type="password"]:visible'),
    'password',
  );
  await usernameInput.fill(username);
  await passwordInput.fill(password);
  await page.getByRole('button', { name: /đăng nhập|sign in/i }).click();

  const captchaShown = page.getByText(captchaText).first().waitFor({ state: 'visible', timeout: 25_000 }).then(() => 'captcha').catch(() => null);
  const otpShown = page.getByText(otpText).first().waitFor({ state: 'visible', timeout: 25_000 }).then(() => 'otp').catch(() => null);
  const passwordFieldHidden = passwordInput.waitFor({ state: 'hidden', timeout: 25_000 }).then(() => 'next-screen').catch(() => null);
  const outcome = await Promise.race([captchaShown, otpShown, passwordFieldHidden]);
  if (outcome === 'captcha') throw new HumanInterventionRequiredError('ERP requested CAPTCHA. Automation stopped for manual handling.');
  if (outcome === 'otp') throw new OtpRequiredError('ERP requested a one-time code after sign-in.');
  if (outcome !== 'next-screen') throw new Error('ERP login did not complete before timeout.');
  if (await page.getByText(captchaText).first().isVisible().catch(() => false)) {
    throw new HumanInterventionRequiredError('ERP requested CAPTCHA. Automation stopped for manual handling.');
  }
  if (await page.getByText(otpText).first().isVisible().catch(() => false)) {
    throw new OtpRequiredError('ERP requested a one-time code after sign-in.');
  }
  return { loggedIn: true };
}
