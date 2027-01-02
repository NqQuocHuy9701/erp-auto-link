import test from 'node:test';
import assert from 'node:assert/strict';
import { isCognitoUrl, waitForInitialAuthScreen } from '../src/erp/session.js';

test('detects Amazon Cognito URLs safely', () => {
  assert.equal(isCognitoUrl('https://my-app.auth.ap-southeast-1.amazoncognito.com/login'), true);
  assert.equal(isCognitoUrl('https://erp-tutor-city.vuihoc.vn/tutor/operational-class'), false);
  assert.equal(isCognitoUrl('not-a-url'), false);
});

test('waitForInitialAuthScreen detects delayed redirect to Cognito after domcontentloaded', async () => {
  let checks = 0;
  const page = {
    url: () => {
      checks += 1;
      return checks >= 3
        ? 'https://my-app.auth.ap-southeast-1.amazoncognito.com/login'
        : 'https://erp-tutor-city.vuihoc.vn/tutor/operational-class';
    },
    getByPlaceholder: () => ({ isVisible: async () => false }),
    locator: () => ({ first: () => ({ isVisible: async () => false }) }),
    waitForTimeout: async () => {},
  };

  const screen = await waitForInitialAuthScreen(page, { timeoutMs: 2_000, pollIntervalMs: 1, settleMs: 0 });
  assert.equal(screen, 'cognito');
});

test('waitForInitialAuthScreen returns erp-login only after password input stays off Cognito', async () => {
  const page = {
    url: () => 'https://erp-tutor-city.vuihoc.vn/login',
    getByPlaceholder: () => ({ isVisible: async () => false }),
    locator: () => ({ first: () => ({ isVisible: async () => true }) }),
    waitForTimeout: async () => {},
  };

  const screen = await waitForInitialAuthScreen(page, { timeoutMs: 2_000, pollIntervalMs: 1, settleMs: 0 });
  assert.equal(screen, 'erp-login');
});
