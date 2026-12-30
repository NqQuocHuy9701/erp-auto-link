import { resolveSheetTitle, sheetsRequest } from './reader.js';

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
