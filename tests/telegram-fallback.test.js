import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildWorkflowReplyMarkup,
  buildWorkflowUrls,
  formatTelegramCompletionMessage,
  formatTelegramFailureMessage,
  notifyAndWaitForTelegramRetry,
  parseTelegramFallbackReply,
} from '../src/erp/telegram-fallback.js';

test('parses /retry, targeted /retry codes, /skip, and /cancel commands', () => {
  assert.deepEqual(parseTelegramFallbackReply('/retry'), { action: 'retry' });
  assert.deepEqual(parseTelegramFallbackReply('/retry@mybot'), { action: 'retry' });
  assert.deepEqual(
    parseTelegramFallbackReply('/retry TOAN.2026.1, TVTTH.2026.0041 TOAN.2026.1'),
    { action: 'retry', classCodes: ['TOAN.2026.1', 'TVTTH.2026.0041'] },
  );
  assert.deepEqual(parseTelegramFallbackReply('/skip'), { action: 'skip' });
  assert.deepEqual(parseTelegramFallbackReply('/cancel@mybot'), { action: 'skip' });
  assert.equal(parseTelegramFallbackReply('hello'), null);
});

test('builds GitHub Actions workflow and run buttons when repository metadata is set', () => {
  const urls = buildWorkflowUrls({
    githubServerUrl: 'https://github.com/',
    githubRepository: 'org/erp-agent',
    githubRunId: '123456',
  });
  assert.equal(urls.workflowUrl, 'https://github.com/org/erp-agent/actions/workflows/erp-daily-sync.yml');
  assert.equal(urls.runUrl, 'https://github.com/org/erp-agent/actions/runs/123456');
  assert.deepEqual(buildWorkflowReplyMarkup(urls), {
    inline_keyboard: [[
      { text: 'Chạy lại Workflow', url: urls.workflowUrl },
      { text: 'Xem Log', url: urls.runUrl },
    ]],
  });
});

test('formats failure message with failed items, retry_classes, and Telegram length limit', () => {
  const text = formatTelegramFailureMessage({
    summary: {
      matched: 10,
      written: 10,
      dryRun: 0,
      failed: 2,
      notFound: 1,
      timeMismatch: 0,
      ambiguous: 0,
      failedItems: [
        { rowNumber: 12, classCode: 'A.1', error: 'Copy timeout' },
        { rowNumber: 14, classCode: 'B.2', error: 'Strict mode error' },
      ],
      notFoundItems: [{ rowNumber: 24, classCode: 'TVTTH.2026.0041' }],
    },
    dryRun: false,
    waitSeconds: 120,
    workflowUrl: 'https://github.com/org/repo/actions/workflows/erp-daily-sync.yml',
  });
  assert.match(text, /Dòng 12 \| A\.1: Copy timeout/);
  assert.match(text, /TVTTH\.2026\.0041/);
  assert.match(text, /\/retry/);
  assert.match(text, /retry_classes: A\.1,B\.2/);
});

test('notifyAndWaitForTelegramRetry skips stale updates and accepts authorized /retry reply', async () => {
  const sent = [];
  let getUpdatesCall = 0;
  const callTelegram = async (_token, method, body) => {
    if (method === 'sendMessage') {
      sent.push(body);
      return { message_id: sent.length };
    }
    if (method === 'getUpdates') {
      getUpdatesCall += 1;
      if (getUpdatesCall === 1) return [{ update_id: 10, message: { text: '/skip', chat: { id: 99, type: 'private' }, from: { id: 99 } } }];
      return [
        { update_id: 11, message: { text: '/retry', chat: { id: 777, type: 'private' }, from: { id: 777 } } },
        { update_id: 12, message: { text: '/retry A.1', chat: { id: 99, type: 'private' }, from: { id: 99 } } },
      ];
    }
    throw new Error(`Unexpected method: ${method}`);
  };

  const decision = await notifyAndWaitForTelegramRetry({
    botToken: 'token',
    chatId: '99',
    waitSeconds: 30,
    summary: { matched: 1, failed: 1, notFound: 0, timeMismatch: 0, ambiguous: 0, dryRun: 1, failedItems: [{ rowNumber: 2, classCode: 'A.1', error: 'timeout' }] },
    dryRun: true,
    githubRepository: 'org/repo',
    callTelegram,
  });

  assert.deepEqual(decision, { action: 'retry', classCodes: ['A.1'] });
  assert.equal(sent.length, 2);
  assert.ok(sent[0].reply_markup?.inline_keyboard?.length === 1);
});

test('notifyAndWaitForTelegramRetry returns disabled immediately when waitSeconds is 0', async () => {
  const sent = [];
  const decision = await notifyAndWaitForTelegramRetry({
    botToken: 'token',
    chatId: '99',
    waitSeconds: 0,
    summary: { matched: 1, failed: 1, failedItems: [{ rowNumber: 2, classCode: 'A.1', error: 'err' }] },
    callTelegram: async (_token, method, body) => {
      assert.equal(method, 'sendMessage');
      sent.push(body);
      return { message_id: 1 };
    },
  });
  assert.deepEqual(decision, { action: 'skip', reason: 'disabled' });
  assert.equal(sent.length, 1);
});

test('formatTelegramCompletionMessage includes summary counts and notFound class codes', () => {
  const text = formatTelegramCompletionMessage({
    summary: {
      matched: 11,
      written: 11,
      dryRun: 0,
      failed: 0,
      notFound: 1,
      timeMismatch: 0,
      ambiguous: 0,
      noAvailableLinks: 0,
      notFoundItems: [{ rowNumber: 24, classCode: 'TVTTH.2026.0041' }],
    },
    dryRun: false,
  });
  assert.match(text, /hoàn tất \(LIVE\)/i);
  assert.match(text, /ghi 11/);
  assert.match(text, /Dòng 24 \| TVTTH\.2026\.0041/);
});
