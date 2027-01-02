import { copyClassUrl } from '../erp/clipboard.js';
import { searchClasses, applyTodayAllocatedFilter, vietnamToday } from '../erp/search.js';
import { formatClassInLinks, matchClassResult } from './matching.js';
import { updateClassLink } from '../sheets/writer.js';
import { isValidClassInUrl } from '../utils/validators.js';

const DEFAULT_MAX_ATTEMPTS = 2;
const DEFAULT_RETRY_DELAY_MS = 1_500;

export function summarizeOutcomes(outcomesByRow) {
  const summary = {
    matched: 0,
    notFound: 0,
    timeMismatch: 0,
    ambiguous: 0,
    failed: 0,
    noAvailableLinks: 0,
    written: 0,
    dryRun: 0,
    retried: 0,
    recoveredByRetry: 0,
    failedItems: [],
    notFoundItems: [],
  };
  for (const outcome of outcomesByRow.values()) {
    if (outcome.retried) summary.retried += 1;
    if (outcome.recoveredByRetry) summary.recoveredByRetry += 1;
    switch (outcome.status) {
      case 'MATCHED':
        summary.matched += 1;
        if (outcome.dryRun) summary.dryRun += 1;
        else summary.written += 1;
        break;
      case 'NOT_FOUND':
        summary.notFound += 1;
        summary.notFoundItems.push({ rowNumber: outcome.rowNumber, classCode: outcome.classCode });
        break;
      case 'TIME_MISMATCH':
        summary.timeMismatch += 1;
        break;
      case 'AMBIGUOUS':
        summary.ambiguous += 1;
        break;
      case 'NO_AVAILABLE_LINKS':
        summary.noAvailableLinks += 1;
        break;
      case 'FAILED':
        summary.failed += 1;
        summary.failedItems.push({
          rowNumber: outcome.rowNumber,
          classCode: outcome.classCode,
          error: outcome.error,
        });
        break;
      default:
        break;
    }
  }
  return summary;
}

export function formatSummaryForLog(summary) {
  return {
    matched: summary.matched,
    notFound: summary.notFound,
    timeMismatch: summary.timeMismatch,
    ambiguous: summary.ambiguous,
    failed: summary.failed,
    noAvailableLinks: summary.noAvailableLinks,
    written: summary.written,
    dryRun: summary.dryRun,
    retried: summary.retried,
    recoveredByRetry: summary.recoveredByRetry,
  };
}

async function processSingleRecord({ page, record, config, deps }) {
  const erpResults = await deps.searchClasses(page, record.classCode);
  const match = matchClassResult({
    classCode: record.classCode,
    classTimeSlots: record.classTimeSlots,
    erpResults,
  });
  if (match.status !== 'MATCHED') {
    return {
      rowNumber: record.rowNumber,
      classCode: record.classCode,
      status: match.status,
    };
  }

  const matchesWithLinks = [];
  for (const result of match.matches) {
    const actionCell = result.row.getByRole('cell').last();
    const actionText = await actionCell.innerText().catch(() => '');
    if (/buổi học đã kết thúc/iu.test(actionText)) {
      matchesWithLinks.push({ ...result, status: 'Buổi học đã kết thúc' });
      continue;
    }
    const url = await deps.copyClassUrl(page, result.row);
    if (!isValidClassInUrl(url)) throw new Error('Copied ClassIn link did not pass URL validation.');
    matchesWithLinks.push({ ...result, url });
  }
  if (!matchesWithLinks.some(({ url }) => url)) {
    return {
      rowNumber: record.rowNumber,
      classCode: record.classCode,
      status: 'NO_AVAILABLE_LINKS',
    };
  }
  const value = formatClassInLinks(matchesWithLinks);
  const update = await deps.updateClassLink({
    spreadsheetId: config.spreadsheetId,
    sheetGid: config.sheetGid,
    serviceAccountJson: config.googleServiceAccount,
    rowNumber: record.rowNumber,
    value,
    dryRun: config.dryRun,
  });
  return {
    rowNumber: record.rowNumber,
    classCode: record.classCode,
    status: 'MATCHED',
    shifts: matchesWithLinks.length,
    range: update.range,
    dryRun: update.dryRun,
  };
}

export async function runSyncPass({
  page,
  records,
  config,
  logger,
  today = vietnamToday(),
  classCodes = [],
  skipFilter = false,
  maxAttempts = DEFAULT_MAX_ATTEMPTS,
  retryDelayMs = DEFAULT_RETRY_DELAY_MS,
  deps = {},
}) {
  if (!Array.isArray(records)) throw new Error('Sheet class records must be an array.');
  const resolvedDeps = {
    applyTodayAllocatedFilter,
    searchClasses,
    copyClassUrl,
    updateClassLink,
    sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
    ...deps,
  };

  if (!skipFilter) {
    await resolvedDeps.applyTodayAllocatedFilter(page, today);
    logger.info('ERP advanced search applied for today and allocation status “Đã phân bổ”.', { date: today });
  }

  const filterSet = new Set((classCodes ?? []).map((code) => String(code).trim()).filter(Boolean));
  const boundedAttempts = Math.max(1, Number(maxAttempts) || 1);
  const outcomes = new Map();

  for (const record of records) {
    if (!record.classCode || !record.classTimeSlots?.length) continue;
    if (filterSet.size && !filterSet.has(record.classCode.trim())) continue;

    let finalOutcome = null;
    let attemptCount = 0;

    for (let attempt = 1; attempt <= boundedAttempts; attempt += 1) {
      attemptCount = attempt;
      try {
        finalOutcome = await processSingleRecord({ page, record, config, deps: resolvedDeps });
        const shouldRetryEmpty = finalOutcome.status === 'NOT_FOUND' && attempt < boundedAttempts;
        if (!shouldRetryEmpty) break;
        logger.warn('ERP search returned NOT_FOUND; retrying class once before recording final status.', {
          rowNumber: record.rowNumber, classCode: record.classCode, attempt,
        });
      } catch (error) {
        finalOutcome = {
          rowNumber: record.rowNumber,
          classCode: record.classCode,
          status: 'FAILED',
          error: error.message,
        };
        if (attempt < boundedAttempts) {
          logger.warn('ERP link lookup failed; retrying class automatically.', {
            rowNumber: record.rowNumber, classCode: record.classCode, attempt, error: error.message,
          });
        }
      }
      if (retryDelayMs > 0) await resolvedDeps.sleep(retryDelayMs);
    }

    const retried = attemptCount > 1;
    const recoveredByRetry = retried && finalOutcome.status === 'MATCHED';
    const outcome = { ...finalOutcome, retried, recoveredByRetry };
    outcomes.set(record.rowNumber, outcome);

    if (outcome.status === 'MATCHED') {
      logger.info(outcome.dryRun ? 'Exact ERP links found; dry run left the Sheet unchanged.' : 'Exact ERP links written to the class row.', {
        rowNumber: outcome.rowNumber,
        classCode: outcome.classCode,
        shifts: outcome.shifts,
        range: outcome.range,
        dryRun: outcome.dryRun,
        ...(recoveredByRetry ? { recoveredByRetry: true } : {}),
      });
    } else if (outcome.status === 'NO_AVAILABLE_LINKS') {
      logger.warn('No ClassIn login link was available for this class; the teacher-link cell was left unchanged.', {
        rowNumber: outcome.rowNumber, classCode: outcome.classCode,
      });
    } else if (outcome.status === 'FAILED') {
      logger.error('ERP link lookup failed for a class; its Sheet cell was left unchanged.', {
        rowNumber: outcome.rowNumber, classCode: outcome.classCode, error: outcome.error,
      });
    } else {
      logger.warn('ERP class row was left unchanged because a unique class code/shift match was not found.', {
        rowNumber: outcome.rowNumber, classCode: outcome.classCode, status: outcome.status,
      });
    }
  }

  return { outcomes, summary: summarizeOutcomes(outcomes) };
}

export async function syncClassLinks(params) {
  const { summary } = await runSyncPass(params);
  return summary;
}
