import test from 'node:test';
import assert from 'node:assert/strict';
import { parseTelegramOtpReply, retryTelegramGetUpdates } from '../src/erp/telegram-otp.js';

test('accepts a six-digit OTP with the bot command', () => {
  assert.deepEqual(parseTelegramOtpReply('/otp 123456'), { code: '123456' });
});

test('accepts a plain six-digit OTP message', () => {
  assert.deepEqual(parseTelegramOtpReply('654321'), { code: '654321' });
});

test('ignores messages that are not a six-digit code', () => {
  assert.equal(parseTelegramOtpReply('12345'), null);
  assert.equal(parseTelegramOtpReply('my code is 123456'), null);
});

test('recognizes the cancel command', () => {
  assert.deepEqual(parseTelegramOtpReply('/cancel'), { cancelled: true });
});

test('retries Telegram getUpdates after a temporary competing poller conflict', async () => {
  let calls = 0;
  const updates = await retryTelegramGetUpdates(async () => {
    calls += 1;
    if (calls < 3) throw new Error('Telegram getUpdates request failed (HTTP 409).');
    return [{ update_id: 1 }];
  }, { maxAttempts: 3, baseDelayMs: 0 });
  assert.equal(calls, 3);
  assert.deepEqual(updates, [{ update_id: 1 }]);
});

test('does not retry Telegram errors other than a 409 conflict', async () => {
  let calls = 0;
  await assert.rejects(
    retryTelegramGetUpdates(async () => {
      calls += 1;
      throw new Error('Telegram getUpdates request failed (HTTP 500).');
    }, { maxAttempts: 3, baseDelayMs: 0 }),
    /HTTP 500/,
  );
  assert.equal(calls, 1);
});
