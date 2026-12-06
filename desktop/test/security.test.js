'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { isAppUrl, isSafeExternalUrl } = require('../src/security');

const origin = 'http://127.0.0.1:43123';

test('isAppUrl only accepts the exact backend origin', () => {
  assert.ok(isAppUrl(`${origin}/`, origin));
  assert.ok(isAppUrl(`${origin}/api/credentials`, origin));
  assert.ok(isAppUrl(`blob:${origin}/9f1c`, origin), 'blob URLs minted by the page');
  assert.ok(!isAppUrl('http://127.0.0.1:43124/', origin), 'other port');
  assert.ok(!isAppUrl('http://localhost:43123/', origin), 'other host name');
  assert.ok(!isAppUrl('https://fonts.googleapis.com/css2', origin));
  assert.ok(!isAppUrl('file:///etc/passwd', origin));
  assert.ok(!isAppUrl('not a url', origin));
});

test('isSafeExternalUrl allows plain https only', () => {
  assert.ok(isSafeExternalUrl('https://github.com/'));
  assert.ok(!isSafeExternalUrl('http://example.com/'));
  assert.ok(!isSafeExternalUrl('file:///C:/Windows/system32/calc.exe'));
  assert.ok(!isSafeExternalUrl('smb://host/share'));
  assert.ok(!isSafeExternalUrl('https://user:pass@example.com/'));
});
