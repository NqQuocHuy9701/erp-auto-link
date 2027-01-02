import test from 'node:test';
import assert from 'node:assert/strict';
import { findAllocationStatusSelect, isTodayDateRange, searchClasses, vietnamToday } from '../src/erp/search.js';

test('uses Vietnam local date when the UTC date has not rolled over locally', () => {
  assert.equal(vietnamToday(new Date('2026-12-30T16:30:00.000Z')), '2026-12-30');
});

test('uses Vietnam next day after UTC evening crosses midnight locally', () => {
  assert.equal(vietnamToday(new Date('2026-12-30T17:30:00.000Z')), '2026-12-31');
});

test('recognizes the ERP single-day range display', () => {
  assert.equal(isTodayDateRange('30/12/2026 ~ 30/12/2026', '2026-12-30'), true);
  assert.equal(isTodayDateRange('29/12/2026 ~ 29/12/2026', '2026-12-30'), false);
});

function createFakeSearchPage({ pollsBeforeResult = 2, alwaysEmpty = false, loadingOnFirstPolls = 0, code = 'TVTTH.2026.0041' } = {}) {
  let poll = 0;
  let searchClicked = 0;
  const row = {
    isVisible: async () => true,
    getByRole: () => ({
      all: async () => [
        { innerText: async () => code },
        { innerText: async () => '08:30 - 12:00' },
      ],
    }),
  };
  return {
    getSearchClicks: () => searchClicked,
    getByPlaceholder: () => ({
      waitFor: async () => {},
      fill: async () => {},
      inputValue: async () => code,
    }),
    getByRole: (role) => {
      if (role === 'button') {
        return { first: () => ({ click: async () => { searchClicked += 1; } }) };
      }
      if (role === 'row') {
        return {
          all: async () => {
            poll += 1;
            if (!alwaysEmpty && poll > pollsBeforeResult) return [row];
            return [];
          },
        };
      }
      throw new Error(`Unexpected role: ${role}`);
    },
    getByText: () => ({
      filter: () => ({
        first: () => ({
          isVisible: async () => true,
        }),
      }),
    }),
    locator: () => ({
      first: () => ({
        isVisible: async () => poll <= loadingOnFirstPolls,
      }),
    }),
    waitForTimeout: async () => {},
  };
}

test('searchClasses waits past a stale empty state until real results arrive', async () => {
  const page = createFakeSearchPage({ pollsBeforeResult: 2, loadingOnFirstPolls: 1 });
  const results = await searchClasses(page, 'TVTTH.2026.0041', {
    minWaitMs: 0,
    timeoutMs: 2_000,
    pollIntervalMs: 1,
    emptyConfirmMs: 20,
    requiredEmptyChecks: 3,
  });
  assert.equal(page.getSearchClicks(), 1);
  assert.equal(results.length, 1);
  assert.equal(results[0].classCode, 'TVTTH.2026.0041');
});

test('searchClasses returns empty array only after empty state stays stable', async () => {
  const page = createFakeSearchPage({ alwaysEmpty: true });
  const results = await searchClasses(page, 'TVTTH.2026.0041', {
    minWaitMs: 0,
    timeoutMs: 2_000,
    pollIntervalMs: 5,
    emptyConfirmMs: 10,
    requiredEmptyChecks: 3,
  });
  assert.deepEqual(results, []);
});

function createFakeSelect(text) {
  return {
    text,
    innerText: async () => text,
    locator: () => ({ first: () => ({ inputValue: async () => '' }) }),
  };
}

test('findAllocationStatusSelect ignores wrapper container with multiple selects and picks selects[1]', async () => {
  const selects = [createFakeSelect('Ca học'), createFakeSelect('Tất cả'), createFakeSelect('Môn học')];
  const page = {
    locator: (selector) => {
      if (selector === '.v-select:visible') return { all: async () => selects };
      return {
        filter: function self() { return this; },
        last: () => ({
          locator: () => ({
            count: async () => selects.length,
            first: () => selects[0],
          }),
        }),
      };
    },
  };

  const picked = await findAllocationStatusSelect(page);
  assert.equal(picked, selects[1]);
});

test('findAllocationStatusSelect picks the select displaying allocation status text directly', async () => {
  const selects = [createFakeSelect('Ca học'), createFakeSelect('Môn học'), createFakeSelect('Chưa phân bổ')];
  const page = {
    locator: (selector) => {
      if (selector === '.v-select:visible') return { all: async () => selects };
      throw new Error('Should not fall back to container lookup');
    },
  };

  const picked = await findAllocationStatusSelect(page);
  assert.equal(picked, selects[2]);
});
