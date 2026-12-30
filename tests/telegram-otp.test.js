import test from 'node:test';
import assert from 'node:assert/strict';
import { parseTelegramOtpReply } from '../src/erp/telegram-otp.js';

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
