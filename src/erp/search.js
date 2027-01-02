import { normalizeTimeRange } from '../services/matching.js';

let emittedEmptySearchDiagnostic = false;

async function clickAdvancedToggle(page) {
  const searchButton = page.getByRole('button', { name: /^tìm kiếm$/i }).first();
  await searchButton.waitFor({ state: 'visible' });
  const buttonGroup = searchButton.locator('xpath=..');
  const caretButton = buttonGroup.locator('button.search-contact--dropdown:visible');
  await caretButton.waitFor({ state: 'visible', timeout: 5_000 });
  await caretButton.click();
}

export function isTodayDateRange(value, date) {
  const [year, month, day] = date.split('-');
  const formattedDate = `${day}/${month}/${year}`;
  const dateRangePattern = new RegExp(`${formattedDate}\\s*[~–-]\\s*${formattedDate}`, 'u');
  return dateRangePattern.test(String(value ?? ''));
}

async function ensureTodayDateFilter(page, date) {
  const [year, month, day] = date.split('-');
  const formattedDate = `${day}/${month}/${year}`;
  const dateRangePattern = new RegExp(`${formattedDate}\\s*[~–-]\\s*${formattedDate}`, 'u');
  const matchingText = page.getByText(dateRangePattern).filter({ visible: true }).first();
  if (await matchingText.isVisible().catch(() => false)) return;

  const visibleInputs = await page.locator('input:visible').all();
  for (const input of visibleInputs) {
    const value = await input.inputValue().catch(() => '');
    if (dateRangePattern.test(value) || value === date) return;
  }

  const dayText = page.getByText('Ngày học', { exact: true }).filter({ visible: true }).first();
  for (let depth = 1; depth <= 4; depth += 1) {
    const ancestorText = await dayText.locator(`xpath=ancestor::*[${depth}]`).innerText().catch(() => '');
    if (dateRangePattern.test(ancestorText)) return;
  }
  throw new Error('ERP advanced search did not show today as the selected class date.');
}

export function vietnamToday(now = new Date()) {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Ho_Chi_Minh', year: 'numeric', month: '2-digit', day: '2-digit',
  }).formatToParts(now);
  const part = Object.fromEntries(parts.map(({ type, value }) => [type, value]));
  return `${part.year}-${part.month}-${part.day}`;
}

export async function findAllocationStatusSelect(page) {
  const selects = await page.locator('.v-select:visible').all();
  for (const select of selects) {
    const text = `${await select.innerText().catch(() => '')} ${await select.locator('input:visible').first().inputValue().catch(() => '')}`;
    if (/đã\s+phân\s+bổ|chưa\s+phân\s+bổ/iu.test(text)) return select;
  }

  const labeledContainer = page.locator('.form-group, .el-form-item, div')
    .filter({ hasText: /trạng thái\s+phân\s+bổ/i })
    .filter({ has: page.locator('.v-select:visible') })
    .filter({ visible: true })
    .last();
  const containerSelects = labeledContainer.locator('.v-select:visible');
  // Check raw count BEFORE calling .first(), because .first().count() is always <= 1.
  if ((await containerSelects.count().catch(() => 0)) === 1) return containerSelects.first();

  // In the advanced filter panel the controls are ordered: class time,
  // allocation status, then subject.
  return selects[1] ?? null;
}

async function ensureAllocatedStatusFilter(page) {
  const statusSelect = await findAllocationStatusSelect(page);
  if (!statusSelect) throw new Error('ERP advanced search did not show the allocation status filter.');

  const selectedText = async () => `${await statusSelect.innerText().catch(() => '')} ${await statusSelect.locator('input:visible').first().inputValue().catch(() => '')}`;
  if (/đã\s+phân\s+bổ/iu.test(await selectedText())) return;

  await statusSelect.click();
  const allocatedOption = page.getByText(/^đã\s+phân\s+bổ$/i).filter({ visible: true }).last();
  try {
    await allocatedOption.waitFor({ state: 'visible', timeout: 5_000 });
  } catch (error) {
    const selects = await page.locator('.v-select:visible').all();
    const state = await Promise.all(selects.map(async (select) => (await select.innerText().catch(() => '')).trim()));
    throw new Error(`Could not find "Đã phân bổ" option after opening status dropdown (selects=${JSON.stringify(state)}): ${error.message}`);
  }
  await allocatedOption.click();

  const deadline = Date.now() + 3_000;
  while (Date.now() < deadline) {
    if (/đã\s+phân\s+bổ/iu.test(await selectedText())) return;
    await page.waitForTimeout(150);
  }
  throw new Error('ERP allocation status filter did not change to “Đã phân bổ”.');
}

export async function applyTodayAllocatedFilter(page, date = vietnamToday()) {
  const advancedSearch = page.getByRole('button', { name: /tìm kiếm nâng cao/i }).filter({ visible: true }).first();
  if (!(await advancedSearch.isVisible().catch(() => false))) {
    await clickAdvancedToggle(page);
    await advancedSearch.waitFor({ state: 'visible', timeout: 10_000 });
  }

  await ensureTodayDateFilter(page, date);
  await ensureAllocatedStatusFilter(page);
  const visibleSelects = await page.locator('.v-select:visible').all();
  const selectState = await Promise.all(visibleSelects.map(async (select) => ({
    text: (await select.innerText().catch(() => '')).trim(),
    inputValue: await select.locator('input:visible').first().inputValue().catch(() => ''),
  })));
  console.log(`ERP_ADVANCED_FILTERS ${JSON.stringify({ date, allocationStatus: 'Đã phân bổ', selectCount: visibleSelects.length, selectState })}`);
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

export function resetSearchDiagnosticFlag() {
  emittedEmptySearchDiagnostic = false;
}

export async function searchClasses(page, classCode, options = {}) {
  if (!String(classCode ?? '').trim()) throw new Error('A class code is required for ERP search.');
  const {
    minWaitMs = 1_500,
    timeoutMs = 18_000,
    pollIntervalMs = 250,
    emptyConfirmMs = 1_500,
    requiredEmptyChecks = 4,
  } = options;

  const input = page.getByPlaceholder(/tìm kiếm theo class code/i);
  await input.waitFor({ state: 'visible' });
  await input.fill(classCode);
  const inputContainsExpectedCode = (await input.inputValue()).trim() === classCode.trim();
  await page.getByRole('button', { name: /^tìm kiếm$/i }).first().click();
  // Give the ERP a brief moment to start refreshing before checking the table.
  await page.waitForTimeout(minWaitMs);

  const expectedCode = classCode.trim();
  const emptyState = page.getByText(/không tìm thấy kết quả|không có dữ liệu/i).filter({ visible: true }).first();
  const loadingIndicator = page.locator('.el-loading-mask:visible, .v-loading:visible, [aria-busy="true"]:visible, .spinner:visible').first();
  const deadline = Date.now() + timeoutMs;
  let emptySince = null;
  let emptyStableChecks = 0;

  while (Date.now() < deadline) {
    const results = await visibleTableResults(page, expectedCode);
    if (results.length) return results;

    const isLoading = await loadingIndicator.isVisible().catch(() => false);
    if (isLoading) {
      emptySince = null;
      emptyStableChecks = 0;
      await page.waitForTimeout(pollIntervalMs);
      continue;
    }

    if (await emptyState.isVisible().catch(() => false)) {
      if (emptySince === null) emptySince = Date.now();
      emptyStableChecks += 1;
      if (emptyStableChecks >= requiredEmptyChecks && Date.now() - emptySince >= emptyConfirmMs) {
        if (process.env.GITHUB_ACTIONS === 'true' && !emittedEmptySearchDiagnostic) {
          emittedEmptySearchDiagnostic = true;
          const rows = await page.getByRole('row').all();
          const visibleRows = [];
          for (const row of rows) {
            if (!(await row.isVisible().catch(() => false))) continue;
            const cells = await row.getByRole('cell').all();
            const values = await Promise.all(cells.map((cell) => cell.innerText().catch(() => '')));
            visibleRows.push({ cellCount: cells.length, hasExactCode: values.some((value) => value.trim() === expectedCode), hasTime: values.some((value) => Boolean(timeFromCell(value))) });
          }
          console.log(`ERP_SEARCH_EMPTY_DIAGNOSTIC ${JSON.stringify({ inputContainsExpectedCode, visibleRowCount: visibleRows.length, visibleRows, emptyStateVisible: true })}`);
        }
        return [];
      }
    } else {
      emptySince = null;
      emptyStableChecks = 0;
    }
    await page.waitForTimeout(pollIntervalMs);
  }
  throw new Error('ERP class search did not show a result or an empty state before timeout.');
}
