import test from 'node:test';
import assert from 'node:assert/strict';
import { copyClassUrl, extractClassInUrl } from '../src/erp/clipboard.js';

test('extracts a ClassIn URL from text copied with surrounding UI text or escaped JSON', () => {
  assert.equal(
    extractClassInUrl('Đã sao chép link: https://share.classin.com/s/a/?cid=12345'),
    'https://share.classin.com/s/a/?cid=12345',
  );
  assert.equal(
    extractClassInUrl('{"url":"https:\\/\\/share.classin.com\\/s\\/a\\/?cid=12345"}'),
    'https://share.classin.com/s/a/?cid=12345',
  );
  assert.equal(
    extractClassInUrl('classin://www.eeo.cn/enterclass?telephone=0065-20000531216&authTicket=example&classId=1201115589'),
    'classin://www.eeo.cn/enterclass?telephone=0065-20000531216&authTicket=example&classId=1201115589',
  );
});

test('clicks the row copy control and waits for the new link, not stale clipboard text', async () => {
  let clipboard = 'https://share.classin.com/stale';
  let clicks = 0;
  let reads = 0;
  const copyControl = {
    count: async () => 1,
    click: async () => { clicks += 1; },
  };
  const actionCell = {
    locator: () => ({ last: () => copyControl }),
  };
  const resultRow = {
    getByRole: () => ({ all: async () => [actionCell] }),
  };
  const page = {
    evaluate: async (callback) => {
      const source = callback.toString();
      if (source.includes('writeText')) {
        clipboard = '';
        return;
      }
      if (source.includes('readText')) {
        reads += 1;
        return reads < 3 ? '' : clipboard;
      }
      throw new Error('Unexpected page evaluation.');
    },
    waitForTimeout: async () => {
      if (clicks && reads >= 1) clipboard = 'https://share.classin.com/s/a/?cid=12345';
    },
  };

  const url = await copyClassUrl(page, resultRow);
  assert.equal(url, 'https://share.classin.com/s/a/?cid=12345');
  assert.equal(clicks, 1);
  assert.equal(reads, 3);
});

test('ignores unchanged stale clipboard link when clearing clipboard fails', async () => {
  let clipboard = 'https://share.classin.com/previous-row';
  let reads = 0;
  const copyControl = { count: async () => 1, click: async () => {} };
  const actionCell = { locator: () => ({ last: () => copyControl }) };
  const resultRow = { getByRole: () => ({ all: async () => [actionCell] }) };
  const page = {
    evaluate: async (callback) => {
      const source = callback.toString();
      if (source.includes('writeText')) throw new Error('Clipboard write blocked');
      if (source.includes('readText')) {
        reads += 1;
        return clipboard;
      }
      throw new Error('Unexpected page evaluation.');
    },
    waitForTimeout: async () => {
      if (reads >= 2) clipboard = 'https://share.classin.com/current-row';
    },
  };

  const url = await copyClassUrl(page, resultRow);
  assert.equal(url, 'https://share.classin.com/current-row');
});

test('throws when only a disabled explicit copy control exists instead of clicking another icon', async () => {
  const actionCell = {
    locator: (selector) => ({
      last: () => ({
        count: async () => (selector.includes(':not([disabled])') ? 0 : 1),
      }),
    }),
  };
  const resultRow = { getByRole: () => ({ all: async () => [actionCell] }) };
  const page = { evaluate: async () => '', waitForTimeout: async () => {} };

  await assert.rejects(
    copyClassUrl(page, resultRow),
    /copy control is disabled or unavailable/i,
  );
});
