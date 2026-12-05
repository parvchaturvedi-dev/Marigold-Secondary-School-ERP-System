import assert from 'node:assert/strict';
import test from 'node:test';
import {
  ERP_SESSION_COOKIE,
  SCHOLARSHIP_SESSION_COOKIE,
  isScholarshipStudentSessionPath,
} from './session.js';

test('scholarship student endpoints use a cookie separate from ERP sessions', () => {
  assert.notEqual(SCHOLARSHIP_SESSION_COOKIE, ERP_SESSION_COOKIE);
  assert.equal(isScholarshipStudentSessionPath('/api/scholarship-exams/students/login'), true);
  assert.equal(isScholarshipStudentSessionPath('/api/scholarship-exams/students/exams'), true);
  assert.equal(isScholarshipStudentSessionPath('/api/scholarship-exams/admin/exams'), false);
  assert.equal(isScholarshipStudentSessionPath('/api/auth/login'), false);
});
