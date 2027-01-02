import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildDispatchPayload,
  createWorkerHandler,
  handleTelegramUpdate,
  parseTriggerCommand,
} from '../workers/telegram-trigger/worker.js';

test('parseTriggerCommand parses /run variants, /clear_status, /status, and /help', () => {
  assert.deepEqual(parseTriggerCommand('/run'), { command: 'run', dryRun: false, retryClasses: [] });
  assert.deepEqual(parseTriggerCommand('/run dry'), { command: 'run', dryRun: true, retryClasses: [] });
  assert.deepEqual(parseTriggerCommand('/run dry TOAN.2026.2231, MOET.2026.0509'), {
    command: 'run',
    dryRun: true,
    retryClasses: ['TOAN.2026.2231', 'MOET.2026.0509'],
  });
  assert.deepEqual(parseTriggerCommand('/clear_status'), { command: 'clear_status' });
  assert.deepEqual(parseTriggerCommand('/status'), { command: 'status' });
  assert.deepEqual(parseTriggerCommand('/help'), { command: 'help' });
  assert.equal(parseTriggerCommand('hello'), null);
});

test('buildDispatchPayload maps parsed commands to GitHub workflow_dispatch inputs', () => {
  assert.deepEqual(buildDispatchPayload({ command: 'run', dryRun: false, retryClasses: ['A.1'] }, 'main'), {
    ref: 'main',
    inputs: { dry_run: 'false', clear_status_only: 'false', retry_classes: 'A.1' },
  });
  assert.deepEqual(buildDispatchPayload({ command: 'clear_status' }, 'main'), {
    ref: 'main',
    inputs: { dry_run: 'false', clear_status_only: 'true' },
  });
});

test('handleTelegramUpdate ignores unauthorized chat and triggers workflow for authorized /run', async () => {
  const env = {
    TELEGRAM_CHAT_ID: '99',
    TELEGRAM_BOT_TOKEN: 'bot-token',
    GITHUB_TOKEN: 'gh-token',
    GITHUB_REPOSITORY: 'NqQuocHuy9701/erp-auto-link',
    GITHUB_REF: 'main',
  };

  const unauthorized = await handleTelegramUpdate({
    message: { text: '/run', chat: { id: 111, type: 'private' }, from: { id: 111 } },
  }, env, async () => { throw new Error('Should not fetch'); });
  assert.deepEqual(unauthorized, { ignored: true, reason: 'unauthorized_chat' });

  const calls = [];
  const fakeFetch = async (url, options) => {
    calls.push({ url, method: options?.method, body: options?.body ? JSON.parse(options.body) : null });
    return new Response(null, { status: 204 });
  };

  const result = await handleTelegramUpdate({
    message: { text: '/run dry A.1', chat: { id: 99, type: 'private' }, from: { id: 99 } },
  }, env, fakeFetch);

  assert.equal(result.handled, true);
  assert.equal(calls.length, 2);
  assert.match(calls[0].url, /\/dispatches$/);
  assert.deepEqual(calls[0].body, {
    ref: 'main',
    inputs: { dry_run: 'true', clear_status_only: 'false', retry_classes: 'A.1' },
  });
  assert.match(calls[1].url, /sendMessage$/);
});

test('createWorkerHandler enforces TELEGRAM_WEBHOOK_SECRET when configured', async () => {
  const handler = createWorkerHandler(async () => new Response(null, { status: 204 }));
  const req = new Request('https://worker.example', {
    method: 'POST',
    headers: { 'X-Telegram-Bot-Api-Secret-Token': 'wrong' },
    body: JSON.stringify({}),
  });
  const res = await handler(req, { TELEGRAM_WEBHOOK_SECRET: 'expected' });
  assert.equal(res.status, 401);
});
