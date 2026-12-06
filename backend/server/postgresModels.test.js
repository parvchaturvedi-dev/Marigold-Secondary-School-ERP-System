import assert from 'node:assert/strict';
import test from 'node:test';
import ScholarshipStudent from './models/ScholarshipStudent.js';
import { applyProjection, configurePostgresModels } from './postgresModels.js';
import { createPasswordHash, verifyPassword } from './utils/identity.js';

const model = {
  schema: {
    paths: {
      name: { options: {} },
      passwordHash: { options: { select: false } },
      recoveryToken: { options: { select: false } },
    },
  },
};

const document = {
  _id: 'student-id',
  name: 'Student',
  passwordHash: 'stored-hash',
  recoveryToken: 'private-token',
};

test('omits schema fields marked select:false by default', () => {
  assert.deepEqual(applyProjection(document, null, model), {
    _id: 'student-id',
    name: 'Student',
  });
});

test('select +field includes the hidden field without exposing other hidden fields', () => {
  assert.deepEqual(applyProjection(document, '+passwordHash', model), {
    _id: 'student-id',
    name: 'Student',
    passwordHash: 'stored-hash',
  });
});

test('regular inclusion projections do not include hidden fields unless requested', () => {
  assert.deepEqual(applyProjection(document, 'name', model), {
    _id: 'student-id',
    name: 'Student',
  });
});

test('PostgreSQL student login queries can retrieve and verify the selected password hash', async () => {
  const password = 'scholarship-test-password';
  const passwordHash = createPasswordHash(password);
  const student = {
    _id: '507f1f77bcf86cd799439011',
    familyId: 'family-1',
    enrollmentNumber: 'MGPS-123',
    name: 'Student',
    className: '8',
    email: 'student@example.org',
    mobile: '1234567890',
    guardianName: 'Guardian',
    passwordHash,
    isActive: true,
  };

  configurePostgresModels({
    async query() {
      return { rows: [{ legacy_document: student }] };
    },
  });

  const [candidate] = await ScholarshipStudent.find({
    enrollmentNumber: 'MGPS-123',
    isActive: true,
  }).select('+passwordHash');

  assert.equal(verifyPassword(password, candidate.passwordHash), true);
});

test('saving a soft-deleted PostgreSQL student preserves the select:false password hash', async () => {
  const student = {
    _id: '507f1f77bcf86cd799439012',
    familyId: 'family-1',
    enrollmentNumber: 'MGPS-124',
    name: 'Student',
    className: '8',
    email: 'student@example.org',
    mobile: '1234567890',
    guardianName: 'Guardian',
    passwordHash: 'stored-hash',
    isActive: true,
  };
  let savedDocument;

  configurePostgresModels({
    async query(sql, values) {
      if (sql.startsWith('SELECT legacy_document')) {
        return { rows: [{ legacy_document: student }] };
      }
      if (sql.startsWith('INSERT INTO')) {
        savedDocument = JSON.parse(values[1]);
        return { rows: [] };
      }
      throw new Error(`Unexpected PostgreSQL query: ${sql}`);
    },
  });

  const account = await ScholarshipStudent.findOne({
    _id: student._id,
    isActive: true,
  }).select('+passwordHash');
  account.isActive = false;
  await account.save();

  assert.equal(savedDocument.isActive, false);
  assert.equal(savedDocument.passwordHash, student.passwordHash);
});
