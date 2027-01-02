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
const authFailureText = /incorrect username|incorrect password|user does not exist|invalid credentials|authentication failed/iu;

async function fieldByLabelOrType(labelLocator, typeLocator, fieldName) {
  await Promise.any([
    labelLocator.first().waitFor({ state: 'visible', timeout: 15_000 }),
    typeLocator.first().waitFor({ state: 'visible', timeout: 15_000 }),
  ]).catch(() => {});
  const labeledCount = await labelLocator.count();
  if (labeledCount === 1 && await labelLocator.first().isVisible().catch(() => false)) return labelLocator;
  const typedCount = await typeLocator.count();
  if (typedCount === 1) return typeLocator;
  throw new Error(`Could not uniquely identify the ERP ${fieldName} field after waiting for the sign-in form (label matches: ${labeledCount}, visible input matches: ${typedCount}).`);
}

async function waitForCredentialFields(page, { usernamePattern, passwordPattern, usernameTypes, fieldPrefix }) {
  const usernameInput = await fieldByLabelOrType(
    page.getByLabel(usernamePattern),
    page.locator(usernameTypes),
    `${fieldPrefix} username`,
  );
  const passwordInput = await fieldByLabelOrType(
    page.getByLabel(passwordPattern),
    page.locator('input[type="password"]:visible'),
    `${fieldPrefix} password`,
  );
  return { usernameInput, passwordInput };
}

export async function loginToCognito(page, { username, password }) {
  if (!username || !password) throw new Error('COGNITO_USERNAME and COGNITO_PASSWORD are required.');
  const { usernameInput, passwordInput } = await waitForCredentialFields(page, {
    usernamePattern: /^username$/i,
    passwordPattern: /^password$/i,
    usernameTypes: 'input[type="text"]:visible, input[type="email"]:visible, input:not([type]):visible',
    fieldPrefix: 'Cognito',
  });
  await usernameInput.fill(username);
  await passwordInput.fill(password);
  await page.getByRole('button', { name: /sign in/i }).first().click();

  const captchaShown = page.getByText(captchaText).first().waitFor({ state: 'visible', timeout: 25_000 }).then(() => 'captcha').catch(() => null);
  const otpShown = page.getByText(otpText).first().waitFor({ state: 'visible', timeout: 25_000 }).then(() => 'otp').catch(() => null);
  const returnedToErp = page.waitForURL((url) => !url.hostname.includes('amazoncognito.com'), { timeout: 25_000 }).then(() => 'returned-to-erp').catch(() => null);
  const authFailed = page.getByText(authFailureText).first().waitFor({ state: 'visible', timeout: 25_000 }).then(() => 'auth-failed').catch(() => null);
  const outcome = await Promise.race([captchaShown, otpShown, returnedToErp, authFailed]);
  if (outcome === 'captcha') throw new HumanInterventionRequiredError('ERP requested CAPTCHA. Automation stopped for manual handling.');
  if (outcome === 'otp') throw new OtpRequiredError('ERP requested a one-time code after sign-in.');
  if (outcome === 'auth-failed') throw new Error('Cognito rejected the supplied sign-in credentials.');
  if (outcome !== 'returned-to-erp') throw new Error('Cognito sign-in did not return to the ERP before timeout.');
  return { authenticated: true };
}

export async function submitCognitoOtp(page, code) {
  if (!/^\d{6}$/u.test(String(code))) throw new Error('Authenticator code must contain six digits.');
  const codeInput = await fieldByLabelOrType(
    page.getByLabel(/^code$/i),
    page.locator('input[autocomplete="one-time-code"]:visible, input[inputmode="numeric"]:visible, input[type="text"]:visible'),
    'Cognito authenticator code',
  );
  await codeInput.fill(String(code));
  await page.getByRole('button', { name: /sign in/i }).first().click();
  const redirected = page.waitForURL(
    (url) => !url.hostname.includes('amazoncognito.com'),
    { timeout: 45_000, waitUntil: 'domcontentloaded' },
  ).then(() => 'redirected').catch(() => null);
  const rejected = page.getByText(/invalid code|incorrect code|code expired|expired code|try again/i)
    .first().waitFor({ state: 'visible', timeout: 45_000 }).then(() => 'rejected').catch(() => null);
  const outcome = await Promise.race([redirected, rejected]);
  if (outcome === 'rejected') throw new Error('Cognito rejected or expired the authenticator code.');
  if (outcome !== 'redirected') {
    throw new Error('Cognito did not redirect after OTP submission. Check the masked failure screenshot to see whether MFA remains open.');
  }
  return { authenticated: true };
}

function safeUrlLocation(page) {
  try {
    const parsed = new URL(page.url());
    return `${parsed.origin}${parsed.pathname}`;
  } catch {
    return 'unknown';
  }
}

export async function loginToErpApp(page, { username, password }) {
  if (!username || !password) throw new Error('ERP_USERNAME and ERP_PASSWORD are required.');
  if (safeUrlLocation(page).includes('amazoncognito.com')) {
    throw new Error('Expected the ERP login screen, but the browser is still on Cognito sign-in.');
  }
  const searchInput = page.getByPlaceholder(/tìm kiếm theo class code/i);
  if (await searchInput.isVisible().catch(() => false)) return { loggedIn: true, alreadyOnTarget: true };

  const { usernameInput, passwordInput } = await waitForCredentialFields(page, {
    usernamePattern: /^tên đăng nhập(?:\.\.\.)?$/i,
    passwordPattern: /^mật khẩu(?:\.\.\.)?$/i,
    usernameTypes: 'input[type="text"]:visible, input[type="email"]:visible, input:not([type]):visible',
    fieldPrefix: 'ERP',
  });
  await usernameInput.fill(username);
  await passwordInput.fill(password);
  const loginButton = page.getByRole('button', { name: /đăng nhập/i }).first();
  try {
    await loginButton.click({ timeout: 15_000 });
  } catch (error) {
    throw new Error(`Could not click the ERP "Đăng nhập" button on ${safeUrlLocation(page)}: ${error.message}`);
  }
  const policyConsent = page.getByText(/tôi đã đọc và đồng ý với bộ quy tắc ứng xử/i).first();
  const profileVisible = page.getByText(/^thông tin cá nhân$/i).first();
  const targetVisible = searchInput.waitFor({ state: 'visible', timeout: 25_000 }).then(() => 'target').catch(() => null);
  const consentVisible = policyConsent.waitFor({ state: 'visible', timeout: 25_000 }).then(() => 'consent').catch(() => null);
  const profileShown = profileVisible.waitFor({ state: 'visible', timeout: 25_000 }).then(() => 'profile').catch(() => null);
  const outcome = await Promise.race([targetVisible, consentVisible, profileShown]);
  if (await policyConsent.isVisible().catch(() => false)) {
    const consentCheckbox = page.getByRole('checkbox', { name: /tôi đã đọc và đồng ý với bộ quy tắc ứng xử/i });
    if (await consentCheckbox.count() !== 1 || !(await consentCheckbox.isChecked())) {
      throw new HumanInterventionRequiredError('ERP requires the user to review and accept its code of conduct before continuing.');
    }
  }
  if (outcome !== 'target' && outcome !== 'profile' && outcome !== 'consent') {
    throw new Error('ERP login completed without showing a recognized post-login screen.');
  }
  return { loggedIn: true, alreadyOnTarget: outcome === 'target' };
}
