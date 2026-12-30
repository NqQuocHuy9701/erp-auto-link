import test from 'node:test';
import assert from 'node:assert/strict';
import { isValidClassInUrl } from '../src/utils/validators.js';

test('accepts an absolute HTTPS URL', () => {
  assert.equal(isValidClassInUrl('https://classin.example/login/abc'), true);
});

test('rejects non-HTTPS and malformed URLs', () => {
  assert.equal(isValidClassInUrl('http://classin.example/login/abc'), false);
  assert.equal(isValidClassInUrl('not a url'), false);
  assert.equal(isValidClassInUrl('https://user:pass@classin.example/'), false);
});
