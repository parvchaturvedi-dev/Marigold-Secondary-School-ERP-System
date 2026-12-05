import assert from 'node:assert/strict';
import test from 'node:test';
import {
  createAuthToken,
  createScholarshipStudentToken,
  verifyAuthToken,
  verifyScholarshipStudentToken,
} from './authToken.js';

test('scholarship tokens contain only the signed family and selected student identity', () => {
  const claims = {
    familyId: 'family-123',
    enrollmentNumber: 'MGPS-SCH-26-123456',
  };
  const token = createScholarshipStudentToken(claims);

  assert.deepEqual(
    (({ typ, familyId, enrollmentNumber }) => ({ typ, familyId, enrollmentNumber }))(
      verifyScholarshipStudentToken(token)
    ),
    { typ: 'scholarship_student', ...claims }
  );
  assert.equal(verifyScholarshipStudentToken(`${token}invalid`), null);
});

test('student and ERP access tokens cannot be used interchangeably', () => {
  const erpToken = createAuthToken({ _id: 'user-123', username: 'ADMIN', role: 'admin' });
  const studentToken = createScholarshipStudentToken({
    familyId: 'family-123',
    enrollmentNumber: 'MGPS-SCH-26-123456',
  });

  assert.equal(verifyScholarshipStudentToken(erpToken), null);
  assert.equal(verifyAuthToken(studentToken), null);
});
