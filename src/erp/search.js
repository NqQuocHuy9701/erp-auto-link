import { normalizeTimeRange } from '../services/matching.js';

const ADVANCED_TITLE = 'Tìm kiếm nâng cao';

async function clickAdvancedToggle(page) {
  const searchButton = page.getByRole('button', { name: /^tìm kiếm$/i }).first();
  await searchButton.waitFor({ state: 'visible' });
  const bounds = await searchButton.boundingBox();
  if (!bounds) throw new Error('Could not locate the visible ERP search dropdown arrow.');
  // The ERP renders the label and dropdown caret in one split button. Clicking
  // near the right edge opens advanced search; the center submits basic search.
  await page.mouse.click(bounds.x + bounds.width - 8, bounds.y + bounds.height / 2);
}

async function setTodayDateFilter(page, date) {
  const dateInputs = page.locator('input[type="date"]:visible');
  const dateCount = await dateInputs.count();
  if (dateCount >= 2) {
    await dateInputs.nth(0).fill(date);
    await dateInputs.nth(1).fill(date);
    return;
  }
  if (dateCount === 1) {
    await dateInputs.first().fill(date);
    return;
  }

  const visibleInputs = await page.locator('input:visible').all();
  const candidates = [];
  for (const input of visibleInputs) {
    const type = (await input.getAttribute('type')) ?? 'text';
    const placeholder = (await input.getAttribute('placeholder')) ?? '';
    const value = (await input.inputValue().catch(() => ''));
    if (type === 'text' && !/class code|mã gv|tên gv/i.test(placeholder) && !value.includes(':')) candidates.push(input);
  }
  if (candidates.length === 2) {
    const [year, month, day] = date.split('-');
    for (const input of candidates) {
      await input.fill(`${day}/${month}/${year}`);
      await input.press('Tab');
    }
    return;
  }
  if (candidates.length !== 1) {
    throw new Error(`Could not uniquely identify the advanced-search date field (visible text inputs: ${candidates.length}).`);
  }
  const [year, month, day] = date.split('-');
  await candidates[0].fill(`${day}/${month}/${year} ~ ${day}/${month}/${year}`);
  await candidates[0].press('Tab');
}

export function vietnamToday(now = new Date()) {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Ho_Chi_Minh', year: 'numeric', month: '2-digit', day: '2-digit',
  }).formatToParts(now);
  const part = Object.fromEntries(parts.map(({ type, value }) => [type, value]));
  return `${part.year}-${part.month}-${part.day}`;
}

export async function applyTodayAllocatedFilter(page, date = vietnamToday()) {
  const advancedHeading = page.getByText(ADVANCED_TITLE, { exact: true }).filter({ visible: true }).first();
  if (!(await advancedHeading.isVisible().catch(() => false))) {
    await clickAdvancedToggle(page);
    await advancedHeading.waitFor({ state: 'visible', timeout: 10_000 });
  }

  // The caret opens a small menu first; choosing this item opens the date/status panel.
  await advancedHeading.click();
  const advancedSearch = page.getByRole('button', { name: /tìm kiếm nâng cao/i });
  await advancedSearch.waitFor({ state: 'visible', timeout: 10_000 });

  await setTodayDateFilter(page, date);
  await advancedSearch.click();
  await page.waitForTimeout(1_000);
  return date;
}

function timeFromCell(value) {
  const match = String(value ?? '').match(/\d{1,2}:\d{2}\s*[-–—]\s*\d{1,2}:\d{2}/u);
  return match?.[0] ?? '';
}

async function visibleTableResults(page, expectedClassCode) {
  const rows = await page.getByRole('row').all();
  const results = [];
  for (const row of rows) {
    if (!(await row.isVisible().catch(() => false))) continue;
    const cells = await row.getByRole('cell').all();
    if (cells.length < 2) continue;
    const values = await Promise.all(cells.map((cell) => cell.innerText().catch(() => '')));
    const classCode = values.map((value) => value.trim()).find((value) => value === expectedClassCode);
    const classTime = values.map(timeFromCell).find(Boolean);
    if (classCode && classTime && normalizeTimeRange(classTime)) results.push({ classCode, classTime, row });
  }
  return results;
}

export async function searchClasses(page, classCode) {
  if (!String(classCode ?? '').trim()) throw new Error('A class code is required for ERP search.');
  const input = page.getByPlaceholder(/tìm kiếm theo class code/i);
  await input.waitFor({ state: 'visible' });
  await input.fill(classCode);
  await page.getByRole('button', { name: /^tìm kiếm$/i }).click();
  const expectedCode = classCode.trim();
  const emptyState = page.getByText(/không tìm thấy kết quả|không có dữ liệu/i).first();
  const deadline = Date.now() + 15_000;
  while (Date.now() < deadline) {
    const results = await visibleTableResults(page, expectedCode);
    if (results.length) return results;
    if (await emptyState.isVisible().catch(() => false)) return [];
    await page.waitForTimeout(250);
  }
  throw new Error('ERP class search did not show a result or an empty state before timeout.');
}
