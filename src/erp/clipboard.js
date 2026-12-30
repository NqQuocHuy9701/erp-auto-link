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

export async function copyClassUrl(page, resultRow) {
  const cells = await resultRow.getByRole('cell').all();
  if (!cells.length) throw new Error('ERP result row no longer has visible table cells.');
  const actionCell = cells.at(-1);
  let copyControl = actionCell.locator(
    '[title*="copy" i]:visible, [aria-label*="copy" i]:visible, [title*="sao chép" i]:visible, [aria-label*="sao chép" i]:visible, [class*="copy" i]:visible',
  ).last();
  if (!(await copyControl.count())) {
    copyControl = actionCell.locator('button:visible, [role="button"]:visible').last();
  }
  if (!(await copyControl.count())) {
    copyControl = actionCell.locator('i:visible, svg:visible').last();
  }
  if (!(await copyControl.count())) throw new Error('Could not find the visible copy control in the ERP result row.');

  // Clear the previous row's value so a delayed or failed copy can never be
  // mistaken for the current class link.
  try {
    await page.evaluate(() => navigator.clipboard.writeText(''));
  } catch {
    // Some ERP builds use execCommand('copy'); continue and validate the new
    // clipboard value after clicking the row's copy control.
  }
  await copyControl.click();

  let value = '';
  let clipboardReadable = false;
  let lastClipboardLength = 0;
  for (let attempt = 0; attempt < 10; attempt += 1) {
    try {
      value = String(await page.evaluate(() => navigator.clipboard.readText())).trim();
      clipboardReadable = true;
      lastClipboardLength = value.length;
      const extractedUrl = extractClassInUrl(value);
      if (extractedUrl) return extractedUrl;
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
  throw new Error(`ERP copy control was clicked, but no valid ClassIn link appeared in the clipboard within 3 seconds (clipboardLength=${lastClipboardLength}, control=${JSON.stringify(controlDetails)}).`);
}
