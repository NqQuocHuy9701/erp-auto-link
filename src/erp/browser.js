import { chromium } from 'playwright';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';

const MAX_SESSION_AGE_MS = 72 * 60 * 60 * 1000;

export function isStoredSessionFresh(savedAt, now = Date.now()) {
  const timestamp = typeof savedAt === 'number' ? savedAt : Date.parse(savedAt);
  return Number.isFinite(timestamp) && timestamp <= now && now - timestamp <= MAX_SESSION_AGE_MS;
}

async function readStoredSession(sessionStatePath) {
  try {
    const stored = JSON.parse(await readFile(sessionStatePath, 'utf8'));
    if (stored.version !== 1 || !isStoredSessionFresh(stored.savedAt) || !stored.state?.cookies) return null;
    return stored.state;
  } catch {
    return null;
  }
}

export async function launchErpBrowser() {
  const sessionStatePath = resolve(process.env.ERP_SESSION_STATE_PATH || '.auth/erp-session-state.json');
  const storageState = await readStoredSession(sessionStatePath);
  const browser = await chromium.launch({ headless: true });
  const context = await browser.newContext({
    viewport: { width: 1920, height: 1080 },
    permissions: ['clipboard-read', 'clipboard-write'],
    ...(storageState ? { storageState } : {}),
  });
  const page = await context.newPage();
  page.setDefaultTimeout(15_000);
  return { browser, context, page, sessionStatePath, sessionRestored: Boolean(storageState) };
}

export async function saveErpBrowserSession(context, sessionStatePath) {
  const state = await context.storageState();
  await mkdir(dirname(sessionStatePath), { recursive: true });
  await writeFile(sessionStatePath, JSON.stringify({ version: 1, savedAt: Date.now(), state }), {
    encoding: 'utf8',
    mode: 0o600,
  });
}
