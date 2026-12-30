export async function navigateToTargetScreen(page, erpUrl) {
  if (!erpUrl) throw new Error('ERP_URL is required.');
  await page.goto(erpUrl, { waitUntil: 'domcontentloaded' });
  const searchInput = page.getByPlaceholder(/tìm kiếm theo class code/i);
  await searchInput.waitFor({ state: 'visible', timeout: 20_000 });
  return searchInput;
}
