import { normalizeTimeRange } from '../services/matching.js';

async function clickAdvancedToggle(page) {
  const searchButton = page.getByRole('button', { name: /^tìm kiếm$/i }).first();
  await searchButton.waitFor({ state: 'visible' });
  const buttonGroup = searchButton.locator('xpath=..');
  const controlShape = await searchButton.evaluate((element) => ({
    button: { tag: element.tagName, className: element.className, rect: (() => { const rect = element.getBoundingClientRect(); return { x: rect.x, y: rect.y, width: rect.width, height: rect.height }; })(), html: element.outerHTML.slice(0, 1200) },
    parent: { tag: element.parentElement?.tagName, className: element.parentElement?.className, children: [...(element.parentElement?.children ?? [])].map((child) => ({ tag: child.tagName, className: child.className, role: child.getAttribute('role'), ariaLabel: child.getAttribute('aria-label'), text: child.textContent?.trim().slice(0, 70), html: child.outerHTML.slice(0, 450) })) },
  }));
  console.log(`ERP_SEARCH_CONTROLS ${JSON.stringify(controlShape)}`);
  const groupControls = buttonGroup.locator('button:visible, [role="button"]:visible, a:visible');
  if (await groupControls.count() > 1) {
    await groupControls.last().click();
    return;
  }

  const caret = buttonGroup.locator('.mdi-menu-down:visible, .mdi-chevron-down:visible, .v-icon:visible, i:visible, svg:visible').last();
  if (await caret.count()) {
    await caret.click();
    return;
  }

  const bounds = await searchButton.boundingBox();
  if (!bounds) throw new Error('Could not locate the visible ERP search dropdown arrow.');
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
  const advancedSearch = page.getByRole('button', { name: /tìm kiếm nâng cao/i }).filter({ visible: true }).first();
  if (!(await advancedSearch.isVisible().catch(() => false))) {
    await clickAdvancedToggle(page);
    await advancedSearch.waitFor({ state: 'visible', timeout: 10_000 });
  }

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
