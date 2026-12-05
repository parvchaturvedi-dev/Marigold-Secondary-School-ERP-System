import test from 'node:test';
import assert from 'node:assert/strict';
import { indianMobileLookupValues, normalizeIndianMobile } from './indianMobile.js';

test('normalizes ten-digit and +91 Indian mobile numbers', () => {
  assert.equal(normalizeIndianMobile('98765 43210'), '+919876543210');
  assert.equal(normalizeIndianMobile('+91 98765-43210'), '+919876543210');
});

test('rejects invalid Indian mobile numbers', () => {
  assert.equal(normalizeIndianMobile('1234567890'), '');
  assert.equal(normalizeIndianMobile('+1 9876543210'), '');
  assert.equal(normalizeIndianMobile('987654321'), '');
});

test('includes legacy number formats when looking up a mobile login', () => {
  assert.deepEqual(indianMobileLookupValues('+91 98765 43210'), [
    '+919876543210',
    '9876543210',
    '919876543210',
  ]);
});
