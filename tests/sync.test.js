import test from 'node:test';
import assert from 'node:assert/strict';
import { loadConfig, parseClassCodeList } from '../src/config.js';
import { runSyncPass } from '../src/services/sync.js';

function createSilentLogger() {
  return { debug() {}, info() {}, warn() {}, error() {} };
}

function createFakeRow(classCode, classTime) {
  return {
    classCode,
    classTime,
    row: {
      getByRole: () => ({ last: () => ({ innerText: async () => '' }) }),
    },
  };
}

test('parseClassCodeList splits commas/spaces and removes duplicates', () => {
  assert.deepEqual(parseClassCodeList('A.1, B.2; A.1\nC.3'), ['A.1', 'B.2', 'C.3']);
});

test('loadConfig allows RETRY_WAIT_SECONDS=0 and parses RETRY_CLASSES', () => {
  const config = loadConfig({ RETRY_WAIT_SECONDS: '0', RETRY_CLASSES: 'A.1, B.2' });
  assert.equal(config.retryWaitSeconds, 0);
  assert.deepEqual(config.retryClasses, ['A.1', 'B.2']);
});

test('runSyncPass auto-retries transient failure and records recovery', async () => {
  const attempts = new Map();
  const { summary } = await runSyncPass({
    page: {},
    records: [
      { rowNumber: 2, classCode: 'A.1', classTimeSlots: ['08:30 - 12:00'] },
      { rowNumber: 4, classCode: 'B.2', classTimeSlots: ['08:30 - 12:00'] },
    ],
    config: { spreadsheetId: 's', sheetGid: 1, googleServiceAccount: '{}', dryRun: true },
    logger: createSilentLogger(),
    today: '2027-01-02',
    retryDelayMs: 0,
    deps: {
      applyTodayAllocatedFilter: async () => {},
      searchClasses: async (_page, code) => [createFakeRow(code, '08:30 - 12:00')],
      copyClassUrl: async (_page, _row) => {
        const current = (attempts.get('copy') ?? 0) + 1;
        attempts.set('copy', current);
        if (current === 1) throw new Error('Transient clipboard glitch');
        return 'https://share.classin.com/s/ok';
      },
      updateClassLink: async ({ rowNumber }) => ({ updated: false, dryRun: true, range: `Sheet!F${rowNumber}` }),
    },
  });

  assert.equal(summary.matched, 2);
  assert.equal(summary.failed, 0);
  assert.equal(summary.retried, 1);
  assert.equal(summary.recoveredByRetry, 1);
});

test('runSyncPass retries NOT_FOUND once and respects classCodes filter', async () => {
  const calls = [];
  const { summary } = await runSyncPass({
    page: {},
    records: [
      { rowNumber: 2, classCode: 'SKIP.ME', classTimeSlots: ['08:30 - 12:00'] },
      { rowNumber: 4, classCode: 'TRY.ME', classTimeSlots: ['08:30 - 12:00'] },
    ],
    config: { spreadsheetId: 's', sheetGid: 1, googleServiceAccount: '{}', dryRun: true },
    logger: createSilentLogger(),
    today: '2027-01-02',
    classCodes: ['TRY.ME'],
    retryDelayMs: 0,
    deps: {
      applyTodayAllocatedFilter: async () => {},
      searchClasses: async (_page, code) => {
        calls.push(code);
        return calls.length === 1 ? [] : [createFakeRow(code, '08:30 - 12:00')];
      },
      copyClassUrl: async () => 'https://share.classin.com/s/recovered',
      updateClassLink: async ({ rowNumber }) => ({ updated: false, dryRun: true, range: `Sheet!F${rowNumber}` }),
    },
  });

  assert.deepEqual(calls, ['TRY.ME', 'TRY.ME']);
  assert.equal(summary.matched, 1);
  assert.equal(summary.notFound, 0);
  assert.equal(summary.recoveredByRetry, 1);
});
