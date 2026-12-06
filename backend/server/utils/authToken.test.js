import assert from 'node:assert/strict';
import test from 'node:test';
import {
  createAuthToken,
  createScholarshipStudentToken,
  verifyAuthToken,
  verifyScholarshipStudentToken,
} from './authToken.js';

test('scholarship tokens include family, selected student, and password-version claims', () => {
  const claims = {
    familyId: 'family-123',
    enrollmentNumber: 'MGPS-SCH-26-123456',
    passwordVersion: 4,
  };
  const token = createScholarshipStudentToken(claims);

  assert.deepEqual(
    (({ typ, familyId, enrollmentNumber, passwordVersion }) => ({
      typ,
      familyId,
      enrollmentNumber,
      passwordVersion,
    }))(
      verifyScholarshipStudentToken(token)
    ),
    { typ: 'scholarship_student', ...claims }
  );
  assert.equal(verifyScholarshipStudentToken(`${token}invalid`), null);
});

test('scholarship tokens default legacy versions to zero and reject invalid versions', () => {
  const token = createScholarshipStudentToken({
    familyId: 'family-123',
    enrollmentNumber: 'MGPS-SCH-26-123456',
  });
  const invalidToken = createScholarshipStudentToken({
    familyId: 'family-123',
    enrollmentNumber: 'MGPS-SCH-26-123456',
    passwordVersion: -1,
  });

  assert.equal(verifyScholarshipStudentToken(token).passwordVersion, 0);
  assert.equal(verifyScholarshipStudentToken(invalidToken), null);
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
