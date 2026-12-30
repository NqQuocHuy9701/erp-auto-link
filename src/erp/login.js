export class HumanInterventionRequiredError extends Error {
  constructor(message) {
    super(message);
    this.name = 'HumanInterventionRequiredError';
  }
}

const humanVerificationText = /captcha|mã\s*(otp|xác minh|xác thực)|one[- ]time password/iu;

async function fieldByLabelOrType(labelLocator, typeLocator, fieldName) {
  const labeledCount = await labelLocator.count();
  if (labeledCount === 1) return labelLocator;
  const typedCount = await typeLocator.count();
  if (typedCount === 1) return typeLocator;
  throw new Error(`Could not uniquely identify the ERP ${fieldName} field (label matches: ${labeledCount}, visible input matches: ${typedCount}).`);
}

export async function loginToErp(page, { username, password }) {
  if (!username || !password) throw new Error('ERP_USERNAME and ERP_PASSWORD are required.');
  const usernameInput = await fieldByLabelOrType(
    page.getByLabel(/tên đăng nhập/i),
    page.locator('input[type="text"]:visible, input[type="email"]:visible, input:not([type]):visible'),
    'username',
  );
  const passwordInput = await fieldByLabelOrType(
    page.getByLabel(/mật khẩu/i),
    page.locator('input[type="password"]:visible'),
    'password',
  );
  await usernameInput.fill(username);
  await passwordInput.fill(password);
  await page.getByRole('button', { name: /đăng nhập/i }).click();

  const verification = page.getByText(humanVerificationText).first();
  const passwordFieldHidden = passwordInput.waitFor({ state: 'hidden', timeout: 25_000 }).then(() => 'logged-in').catch(() => null);
  const verificationShown = verification.waitFor({ state: 'visible', timeout: 25_000 }).then(() => 'human-verification').catch(() => null);
  const outcome = await Promise.race([passwordFieldHidden, verificationShown]);
  if (outcome === 'human-verification') {
    throw new HumanInterventionRequiredError('ERP requested CAPTCHA or one-time verification. Complete it manually; automation stopped.');
  }
  if (outcome !== 'logged-in') throw new Error('ERP login did not complete before timeout.');
  return { loggedIn: true };
}
