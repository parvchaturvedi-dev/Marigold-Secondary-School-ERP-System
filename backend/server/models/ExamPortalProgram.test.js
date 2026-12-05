import assert from 'node:assert/strict';
import test from 'node:test';
import ExamPortalProgram from './ExamPortalProgram.js';

const validProgram = {
  code: 'MG-EX-2026',
  title: 'Annual Assessment',
  category: 'school_exam',
  status: 'registration_open',
  academicSession: '2026-27',
  startDate: '2026-12-10',
  endDate: '2026-12-12',
  venue: 'Marigold Public School',
  eligibleClasses: ['Class 8'],
  capacity: 120,
  fee: 0,
  createdByUsername: 'ADM-001',
  updatedByUsername: 'ADM-001',
};

test('accepts a complete exam programme', async () => {
  await new ExamPortalProgram(validProgram).validate();
});

test('rejects categories outside the supported exam programme types', async () => {
  const program = new ExamPortalProgram({ ...validProgram, category: 'concert' });
  await assert.rejects(program.validate(), /category/);
});

test('rejects a negative seat capacity', async () => {
  const program = new ExamPortalProgram({ ...validProgram, capacity: -1 });
  await assert.rejects(program.validate(), /capacity/);
});
