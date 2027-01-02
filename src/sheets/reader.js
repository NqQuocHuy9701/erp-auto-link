import { createSign } from 'node:crypto';
import { parseServiceAccount } from '../config.js';

const TOKEN_URL = 'https://oauth2.googleapis.com/token';
const SHEETS_API = 'https://sheets.googleapis.com/v4/spreadsheets';
const TOKEN_REFRESH_MARGIN_MS = 60_000;
const base64url = (value) => Buffer.from(value).toString('base64url');
const tokenCache = new Map();
const sheetTitleCache = new Map();

export function clearSheetsCaches() {
  tokenCache.clear();
  sheetTitleCache.clear();
}

async function accessToken(serviceAccountJson) {
  const account = parseServiceAccount(serviceAccountJson);
  const cached = tokenCache.get(account.client_email);
  if (cached && Date.now() < cached.expiresAt - TOKEN_REFRESH_MARGIN_MS) {
    return cached.token;
  }

  const now = Math.floor(Date.now() / 1000);
  const header = base64url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
  const claim = base64url(JSON.stringify({
    iss: account.client_email,
    scope: 'https://www.googleapis.com/auth/spreadsheets',
    aud: TOKEN_URL,
    iat: now,
    exp: now + 3600,
  }));
  const unsigned = `${header}.${claim}`;
  const signer = createSign('RSA-SHA256');
  signer.update(unsigned);
  signer.end();
  const assertion = `${unsigned}.${signer.sign(account.private_key).toString('base64url')}`;
  const response = await fetch(TOKEN_URL, {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion }),
  });
  if (!response.ok) throw new Error(`Google authentication failed (HTTP ${response.status}).`);
  const data = await response.json();
  if (!data.access_token) throw new Error('Google authentication response did not include an access token.');
  const expiresInMs = Number.isFinite(Number(data.expires_in)) ? Number(data.expires_in) * 1000 : 3600_000;
  tokenCache.set(account.client_email, { token: data.access_token, expiresAt: Date.now() + expiresInMs });
  return data.access_token;
}

export async function sheetsRequest({ spreadsheetId, path = '', serviceAccountJson, method = 'GET', body }) {
  const token = await accessToken(serviceAccountJson);
  const response = await fetch(`${SHEETS_API}/${encodeURIComponent(spreadsheetId)}${path}`, {
    method,
    headers: { authorization: `Bearer ${token}`, ...(body === undefined ? {} : { 'content-type': 'application/json' }) },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  if (!response.ok) throw new Error(`Google Sheets API request failed (HTTP ${response.status}).`);
  return response.status === 204 ? {} : response.json();
}

export async function resolveSheetTitle({ spreadsheetId, sheetGid, serviceAccountJson }) {
  const cacheKey = `${spreadsheetId}:${Number(sheetGid)}`;
  const cached = sheetTitleCache.get(cacheKey);
  if (cached) return cached;

  const data = await sheetsRequest({ spreadsheetId, path: '?fields=sheets(properties(sheetId,title))', serviceAccountJson });
  const match = data.sheets?.find(({ properties }) => properties?.sheetId === Number(sheetGid));
  if (!match?.properties?.title) throw new Error(`No worksheet found for SHEET_GID=${sheetGid}.`);
  sheetTitleCache.set(cacheKey, match.properties.title);
  return match.properties.title;
}

export function parseClassRows(values = []) {
  const rows = (values ?? []).map((cells, index) => ({
    rowNumber: index + 1,
    classCode: String(cells?.[0] ?? '').trim(),
    classTime: String(cells?.[1] ?? '').trim(),
  }));
  const records = [];
  let current = null;

  for (const row of rows) {
    const isFirstRowHeader = row.rowNumber === 1
      && row.classCode.toLocaleLowerCase('vi') === 'mã lớp đào tạo'
      && row.classTime.toLocaleLowerCase('vi') === 'giờ học';
    if (isFirstRowHeader) continue;

    // A completely blank row terminates the previous merged class group so
    // trailing notes or footer text in column D cannot attach to it.
    if (!row.classCode && !row.classTime) {
      if (current) {
        records.push(current);
        current = null;
      }
      continue;
    }

    if (row.classCode) {
      if (current) records.push(current);
      current = { rowNumber: row.rowNumber, classCode: row.classCode, classTimeSlots: [] };
    }
    if (current && row.classTime) {
      current.classTimeSlots.push(...row.classTime.split(/\r?\n/).map((slot) => slot.trim()).filter(Boolean));
    }
  }
  if (current) records.push(current);
  return records;
}

export async function readClassRows({ spreadsheetId, sheetGid, serviceAccountJson }) {
  const title = await resolveSheetTitle({ spreadsheetId, sheetGid, serviceAccountJson });
  const range = `'${title.replaceAll("'", "''")}'!C:D`;
  const data = await sheetsRequest({
    spreadsheetId,
    path: `/values/${encodeURIComponent(range)}?valueRenderOption=FORMATTED_VALUE`,
    serviceAccountJson,
  });
  return parseClassRows(data.values ?? []);
}
