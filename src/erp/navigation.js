export async function navigateToTargetScreen(page, erpUrl) {
  if (!erpUrl) throw new Error('ERP_URL is required.');
  const searchInput = page.getByPlaceholder(/tìm kiếm theo class code/i);
  if (await searchInput.isVisible().catch(() => false)) return searchInput;

  const allocationMenu = page.getByText('Phân bổ tài khoản', { exact: true }).first();
  await allocationMenu.waitFor({ state: 'visible', timeout: 15_000 });
  await allocationMenu.click();
  await searchInput.waitFor({ state: 'visible', timeout: 20_000 });
  return searchInput;
}
