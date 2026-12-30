import test from 'node:test';
import assert from 'node:assert/strict';
import { isValidClassInUrl } from '../src/utils/validators.js';

test('accepts an absolute HTTPS URL', () => {
  assert.equal(isValidClassInUrl('https://classin.example/login/abc'), true);
});

test('accepts the ERP ClassIn custom enterclass link', () => {
  assert.equal(isValidClassInUrl('classin://www.eeo.cn/enterclass?telephone=0065-20000531216&authTicket=example&classId=1201115589'), true);
});

test('rejects non-HTTPS and malformed URLs', () => {
  assert.equal(isValidClassInUrl('http://classin.example/login/abc'), false);
  assert.equal(isValidClassInUrl('not a url'), false);
  assert.equal(isValidClassInUrl('https://user:pass@classin.example/'), false);
  assert.equal(isValidClassInUrl('classin://example.com/enterclass'), false);
  assert.equal(isValidClassInUrl('classin://www.eeo.cn/other'), false);
});
