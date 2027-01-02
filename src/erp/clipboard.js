import { isValidClassInUrl } from '../utils/validators.js';

export function extractClassInUrl(value) {
  const text = String(value ?? '').trim().replace(/\\\//gu, '/').replace(/&amp;/giu, '&');
  if (!text) return '';
  const candidates = [text, ...(text.match(/(?:https?:\/\/|classin:\/\/)[^\s<>"'`]+/giu) ?? [])];
  if (/^(?:www\.)?share\.classin\.com\//iu.test(text)) candidates.push(`https://${text}`);
  for (const candidate of candidates) {
    const normalized = candidate.replace(/[),.;\]}]+$/gu, '');
    if (isValidClassInUrl(normalized)) return normalized;
  }
  return '';
}

const EXPLICIT_COPY_SELECTOR = [
  '[title*="copy" i]:visible',
  '[aria-label*="copy" i]:visible',
  '[title*="sao chép" i]:visible',
  '[aria-label*="sao chép" i]:visible',
  '[class*="copy" i]:visible',
].join(', ');

const ENABLED_COPY_SELECTOR = [
  '[title*="copy" i]:visible:not([disabled]):not([aria-disabled="true"])',
  '[aria-label*="copy" i]:visible:not([disabled]):not([aria-disabled="true"])',
  '[title*="sao chép" i]:visible:not([disabled]):not([aria-disabled="true"])',
  '[aria-label*="sao chép" i]:visible:not([disabled]):not([aria-disabled="true"])',
  '[class*="copy" i]:visible:not([disabled]):not([aria-disabled="true"])',
].join(', ');

export async function copyClassUrl(page, resultRow) {
  const cells = await resultRow.getByRole('cell').all();
  if (!cells.length) throw new Error('ERP result row no longer has visible table cells.');
  const actionCell = cells.at(-1);
  let copyControl = actionCell.locator(ENABLED_COPY_SELECTOR).last();
  if (!(await copyControl.count())) {
    const anyExplicitCopy = actionCell.locator(EXPLICIT_COPY_SELECTOR).last();
    if (await anyExplicitCopy.count()) {
      throw new Error('ERP copy control is disabled or unavailable for this class row.');
    }
    copyControl = actionCell.locator('button:visible:not([disabled]):not([aria-disabled="true"]), [role="button"]:visible:not([aria-disabled="true"])').last();
  }
  if (!(await copyControl.count())) {
    copyControl = actionCell.locator('i:visible, svg:visible').last();
  }
  if (!(await copyControl.count())) throw new Error('Could not find the visible copy control in the ERP result row.');

  // Clear the previous row's value so a delayed or failed copy can never be
  // mistaken for the current class link. If clearing fails, snapshot the old
  // value and ignore it while polling.
  let clipboardCleared = false;
  let previousClipboardValue = '';
  try {
    await page.evaluate(() => navigator.clipboard.writeText(''));
    clipboardCleared = true;
  } catch {
    try {
      previousClipboardValue = String(await page.evaluate(() => navigator.clipboard.readText())).trim();
    } catch {
      previousClipboardValue = '';
    }
  }
  await copyControl.click();

  let value = '';
  let clipboardReadable = false;
  let lastClipboardLength = 0;
  for (let attempt = 0; attempt < 15; attempt += 1) {
    try {
      value = String(await page.evaluate(() => navigator.clipboard.readText())).trim();
      clipboardReadable = true;
      lastClipboardLength = value.length;
      const isStalePreviousValue = !clipboardCleared && previousClipboardValue && value === previousClipboardValue;
      if (!isStalePreviousValue) {
        const extractedUrl = extractClassInUrl(value);
        if (extractedUrl) return extractedUrl;
      }
    } catch {
      clipboardReadable = false;
    }
    await page.waitForTimeout(300);
  }

  if (!clipboardReadable) throw new Error('ERP copy control was clicked, but Chromium did not allow reading the clipboard.');
  const controlDetails = await copyControl.evaluate((element) => ({
    tag: element.tagName.toLowerCase(),
    className: typeof element.className === 'string' ? element.className : '',
    role: element.getAttribute('role') ?? '',
  })).catch(() => ({ tag: 'unknown', className: '', role: '' }));
  throw new Error(`ERP copy control was clicked, but no valid ClassIn link appeared in the clipboard within 4.5 seconds (clipboardLength=${lastClipboardLength}, control=${JSON.stringify(controlDetails)}).`);
}
