import { isValidClassInUrl } from '../utils/validators.js';

export async function copyClassUrl(page, resultRow) {
  const cells = await resultRow.getByRole('cell').all();
  if (!cells.length) throw new Error('ERP result row no longer has visible table cells.');
  const actionCell = cells.at(-1);
  let copyControl = actionCell.locator('button:visible, [role="button"]:visible').last();
  if (!(await copyControl.count())) {
    copyControl = actionCell.locator(
      '[title*="copy" i]:visible, [aria-label*="copy" i]:visible, [title*="sao chép" i]:visible, [class*="copy" i]:visible, i:visible, svg:visible',
    ).last();
  }
  if (!(await copyControl.count())) throw new Error('Could not find the visible copy control in the ERP result row.');

  await copyControl.click();
  await page.waitForTimeout(250);
  let value = '';
  try {
    value = String(await page.evaluate(() => navigator.clipboard.readText())).trim();
  } catch {
    throw new Error('ERP copied a link, but Chromium did not allow reading the clipboard.');
  }
  if (!isValidClassInUrl(value)) throw new Error('ERP clipboard did not contain a valid HTTPS ClassIn link.');
  return value;
}
