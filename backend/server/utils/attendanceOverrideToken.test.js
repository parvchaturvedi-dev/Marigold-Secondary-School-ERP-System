import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildAttendanceOverrideTokenFilter,
  createAttendanceOverrideToken,
  hashAttendanceOverrideToken,
} from './attendanceOverrideToken.js';

test('issued attendance tokens are high-entropy and stored as one-way hashes', () => {
  const first = createAttendanceOverrideToken();
  const second = createAttendanceOverrideToken();

  assert.equal(first.token.length, 43);
  assert.notEqual(first.token, second.token);
  assert.equal(first.tokenHash, hashAttendanceOverrideToken(first.token));
  assert.notEqual(first.tokenHash, first.token);
});

test('token consumption filter binds teacher, class, date, expiry, and unused state', () => {
  const now = new Date('2026-12-05T00:00:00.000Z');
  const filter = buildAttendanceOverrideTokenFilter({
    token: 'secret-token',
    teacherUsername: 'tch-101',
    className: ' CLASS 8 ',
    attendanceDate: '2026-12-04',
    now,
  });

  assert.deepEqual(filter, {
    tokenHash: hashAttendanceOverrideToken('secret-token'),
    teacherUsername: 'TCH-101',
    classKey: 'class 8',
    attendanceDate: '2026-12-04',
    expiresAt: { $gt: now },
    usedAt: null,
    revokedAt: null,
  });
});
