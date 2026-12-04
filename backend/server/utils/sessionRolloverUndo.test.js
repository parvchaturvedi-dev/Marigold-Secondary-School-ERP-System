import assert from 'node:assert/strict';
import test from 'node:test';
import { validateRolloverUndo } from './sessionRolloverUndo.js';

test('allows undo only when the target session is still current and unchanged', () => {
  assert.deepEqual(
    validateRolloverUndo({
      currentSession: '2027-28',
      targetSession: '2027-28',
      expectedSha256: 'post-rollover-hash',
      actualSha256: 'post-rollover-hash',
    }),
    { allowed: true, message: '' }
  );
});

test('blocks undo if the current session or live data has changed', () => {
  const changedSession = validateRolloverUndo({
    currentSession: '2028-29',
    targetSession: '2027-28',
    expectedSha256: 'same-hash',
    actualSha256: 'same-hash',
  });
  assert.equal(changedSession.allowed, false);

  const changedData = validateRolloverUndo({
    currentSession: '2027-28',
    targetSession: '2027-28',
    expectedSha256: 'before',
    actualSha256: 'after',
  });
  assert.equal(changedData.allowed, false);
  assert.match(changedData.message, /Live data changed/);
});
