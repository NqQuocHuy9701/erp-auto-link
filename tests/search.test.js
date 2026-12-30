import test from 'node:test';
import assert from 'node:assert/strict';
import { isTodayDateRange, vietnamToday } from '../src/erp/search.js';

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
