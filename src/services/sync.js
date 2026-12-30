import { copyClassUrl } from '../erp/clipboard.js';
import { searchClasses, applyTodayAllocatedFilter, vietnamToday } from '../erp/search.js';
import { formatClassInLinks, matchClassResult } from './matching.js';
import { updateClassLink } from '../sheets/writer.js';
import { isValidClassInUrl } from '../utils/validators.js';

export async function syncClassLinks({ page, records, config, logger, today = vietnamToday() }) {
  if (!Array.isArray(records)) throw new Error('Sheet class records must be an array.');
  await applyTodayAllocatedFilter(page, today);
  logger.info('ERP advanced search applied for today and allocation status “Đã phân bổ”.', { date: today });

  const summary = { matched: 0, notFound: 0, timeMismatch: 0, ambiguous: 0, failed: 0, noAvailableLinks: 0, written: 0, dryRun: 0 };
  for (const record of records) {
    if (!record.classCode || !record.classTimeSlots?.length) continue;
    try {
      const erpResults = await searchClasses(page, record.classCode);
      const match = matchClassResult({
        classCode: record.classCode,
        classTimeSlots: record.classTimeSlots,
        erpResults,
      });
      if (match.status !== 'MATCHED') {
        summary[match.status === 'NOT_FOUND' ? 'notFound' : match.status === 'TIME_MISMATCH' ? 'timeMismatch' : 'ambiguous'] += 1;
        logger.warn('ERP class row was left unchanged because a unique class code/shift match was not found.', {
          rowNumber: record.rowNumber, classCode: record.classCode, status: match.status,
        });
        continue;
      }

      const matchesWithLinks = [];
      for (const result of match.matches) {
        const actionCell = result.row.getByRole('cell').last();
        const actionText = await actionCell.innerText().catch(() => '');
        if (/buổi học đã kết thúc/iu.test(actionText)) {
          matchesWithLinks.push({ ...result, status: 'Buổi học đã kết thúc' });
          continue;
        }
        const url = await copyClassUrl(page, result.row);
        if (!isValidClassInUrl(url)) throw new Error('Copied ClassIn link did not pass HTTPS URL validation.');
        matchesWithLinks.push({ ...result, url });
      }
      if (!matchesWithLinks.some(({ url }) => url)) {
        summary.noAvailableLinks += 1;
        logger.warn('No ClassIn login link was available for this class; the teacher-link cell was left unchanged.', {
          rowNumber: record.rowNumber, classCode: record.classCode,
        });
        continue;
      }
      const value = formatClassInLinks(matchesWithLinks);
      const update = await updateClassLink({
        spreadsheetId: config.spreadsheetId,
        sheetGid: config.sheetGid,
        serviceAccountJson: config.googleServiceAccount,
        rowNumber: record.rowNumber,
        value,
        dryRun: config.dryRun,
      });
      summary.matched += 1;
      if (update.dryRun) summary.dryRun += 1;
      else summary.written += 1;
      logger.info(update.dryRun ? 'Exact ERP links found; dry run left the Sheet unchanged.' : 'Exact ERP links written to the class row.', {
        rowNumber: record.rowNumber, classCode: record.classCode, shifts: matchesWithLinks.length,
        range: update.range, dryRun: update.dryRun,
      });
    } catch (error) {
      summary.failed += 1;
      logger.error('ERP link lookup failed for a class; its Sheet cell was left unchanged.', {
        rowNumber: record.rowNumber, classCode: record.classCode, error: error.message,
      });
    }
  }
  return summary;
}
