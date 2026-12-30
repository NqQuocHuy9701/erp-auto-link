import { resolveSheetTitle, sheetsRequest } from './reader.js';

export function containsOnlyEndedShiftStatuses(value) {
  const lines = String(value ?? '')
    .replace(/[\u200B-\u200F\uFEFF]/gu, '')
    .split(/\r?\n/u)
    .map((line) => line.trim())
    .filter(Boolean);
  return lines.length > 0 && lines.every((line) => (
    /buổi học đã kết thúc/iu.test(line)
      && !/(?:https?:\/\/|classin:\/\/)/iu.test(line)
  ));
}

export async function updateClassLink({ spreadsheetId, sheetGid, serviceAccountJson, rowNumber, value, dryRun = true }) {
  if (!Number.isInteger(rowNumber) || rowNumber < 1) throw new Error('rowNumber must be a positive integer.');
  const title = await resolveSheetTitle({ spreadsheetId, sheetGid, serviceAccountJson });
  const range = `'${title.replaceAll("'", "''")}'!F${rowNumber}`;
  if (dryRun) return { updated: false, dryRun: true, range, value };
  const response = await sheetsRequest({
    spreadsheetId,
    path: `/values/${encodeURIComponent(range)}?valueInputOption=RAW`,
    serviceAccountJson,
    method: 'PUT',
    body: { values: [[value ?? '']] },
  });
  if (response.updatedCells !== 1) throw new Error(`Expected one updated cell, got ${response.updatedCells ?? 0}.`);
  return { updated: true, dryRun: false, range, updatedCells: response.updatedCells };
}

export async function clearEndedStatusOnlyTeacherLinks({ spreadsheetId, sheetGid, serviceAccountJson, dryRun = true }) {
  const title = await resolveSheetTitle({ spreadsheetId, sheetGid, serviceAccountJson });
  const range = `'${title.replaceAll("'", "''")}'!F2:F`;
  const data = await sheetsRequest({
    spreadsheetId,
    path: `/values/${encodeURIComponent(range)}?valueRenderOption=FORMATTED_VALUE`,
    serviceAccountJson,
  });
  const rows = (data.values ?? [])
    .map((cells, index) => ({ rowNumber: index + 2, value: String(cells[0] ?? '') }))
    .filter(({ value }) => containsOnlyEndedShiftStatuses(value));
  const clearedRows = [];
  for (const { rowNumber } of rows) {
    await updateClassLink({ spreadsheetId, sheetGid, serviceAccountJson, rowNumber, value: '', dryRun });
    clearedRows.push(rowNumber);
  }
  return { cleared: dryRun ? 0 : clearedRows.length, wouldClear: clearedRows.length, dryRun, rows: clearedRows };
}
