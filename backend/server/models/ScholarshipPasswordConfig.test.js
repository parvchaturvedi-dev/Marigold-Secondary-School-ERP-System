import assert from 'node:assert/strict';
import test from 'node:test';
import ScholarshipPasswordConfig from './ScholarshipPasswordConfig.js';
import ScholarshipStudent from './ScholarshipStudent.js';

test('scholarship reset password hashes are excluded from default model projections', () => {
  assert.equal(
    ScholarshipPasswordConfig.schema.path('passwordHash').options.select,
    false
  );
});

test('scholarship student password version defaults to zero for existing accounts', () => {
  const student = new ScholarshipStudent({
    familyId: 'family-123',
    enrollmentNumber: 'MGPS-SCH-26-123456',
    name: 'Student Example',
    className: 'Class 8',
    email: 'student@example.com',
    mobile: '9876543210',
    passwordHash: 'salt:hash',
  });

  assert.equal(student.passwordVersion, 0);
});
