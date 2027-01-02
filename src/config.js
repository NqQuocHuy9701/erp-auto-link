const DEFAULT_SPREADSHEET_ID = '1TNBPfE3a2Hpsfz2ntC0DkTnNZs_7F9ulZmaHLFyyUzU';
const DEFAULT_SHEET_GID = '558501799';

function positiveInteger(value, name) {
  const parsed = Number(value);
  if (!Number.isInteger(parsed) || parsed <= 0) {
    throw new Error(`${name} must be a positive integer.`);
  }
  return parsed;
}

function nonNegativeInteger(value, name) {
  const parsed = Number(value);
  if (!Number.isInteger(parsed) || parsed < 0) {
    throw new Error(`${name} must be a non-negative integer.`);
  }
  return parsed;
}

export function parseClassCodeList(value) {
  return [...new Set(
    String(value ?? '')
      .split(/[\s,;]+/u)
      .map((code) => code.trim())
      .filter(Boolean),
  )];
}

export function loadConfig(env = process.env) {
  const dryRunValue = (env.DRY_RUN ?? 'true').trim().toLowerCase();
  if (!['true', 'false'].includes(dryRunValue)) {
    throw new Error('DRY_RUN must be "true" or "false".');
  }

  return Object.freeze({
    erpUrl: env.ERP_URL?.trim() || '',
    erpUsername: env.ERP_USERNAME?.trim() || '',
    erpPassword: env.ERP_PASSWORD || '',
    cognitoUsername: env.COGNITO_USERNAME?.trim() || '',
    cognitoPassword: env.COGNITO_PASSWORD || '',
    telegramBotToken: env.TELEGRAM_BOT_TOKEN?.trim() || '',
    telegramChatId: env.TELEGRAM_CHAT_ID?.trim() || '',
    otpWaitSeconds: positiveInteger(env.OTP_WAIT_SECONDS ?? '180', 'OTP_WAIT_SECONDS'),
    retryWaitSeconds: nonNegativeInteger(env.RETRY_WAIT_SECONDS ?? '120', 'RETRY_WAIT_SECONDS'),
    retryClasses: parseClassCodeList(env.RETRY_CLASSES),
    githubRepository: env.GITHUB_REPOSITORY?.trim() || '',
    githubServerUrl: env.GITHUB_SERVER_URL?.trim() || 'https://github.com',
    githubRunId: env.GITHUB_RUN_ID?.trim() || '',
    googleServiceAccount: env.GOOGLE_SERVICE_ACCOUNT || '',
    spreadsheetId: env.SPREADSHEET_ID?.trim() || DEFAULT_SPREADSHEET_ID,
    sheetGid: positiveInteger(env.SHEET_GID ?? DEFAULT_SHEET_GID, 'SHEET_GID'),
    dryRun: dryRunValue === 'true',
    logLevel: (env.LOG_LEVEL || 'info').trim().toLowerCase(),
  });
}

export function validateConfig(config, { requireErp = false, requireSheets = false } = {}) {
  const missing = [];
  if (requireErp) {
    if (!config.erpUrl) missing.push('ERP_URL');
    if (!config.erpUsername) missing.push('ERP_USERNAME');
    if (!config.erpPassword) missing.push('ERP_PASSWORD');
    if (!config.cognitoUsername) missing.push('COGNITO_USERNAME');
    if (!config.cognitoPassword) missing.push('COGNITO_PASSWORD');
    if (!config.telegramBotToken) missing.push('TELEGRAM_BOT_TOKEN');
    if (!config.telegramChatId) missing.push('TELEGRAM_CHAT_ID');
  }
  if (requireSheets) {
    if (!config.googleServiceAccount) missing.push('GOOGLE_SERVICE_ACCOUNT');
    if (!config.spreadsheetId) missing.push('SPREADSHEET_ID');
  }
  if (missing.length) throw new Error(`Missing required configuration: ${missing.join(', ')}`);
}

export function parseServiceAccount(value) {
  if (!value?.trim()) throw new Error('GOOGLE_SERVICE_ACCOUNT is required for Google Sheets access.');
  try {
    const credentials = JSON.parse(value);
    if (!credentials.client_email || !credentials.private_key) {
      throw new Error('Service account JSON must contain client_email and private_key.');
    }
    return credentials;
  } catch (error) {
    if (error instanceof SyntaxError) throw new Error('GOOGLE_SERVICE_ACCOUNT must contain valid JSON.');
    throw error;
  }
}
