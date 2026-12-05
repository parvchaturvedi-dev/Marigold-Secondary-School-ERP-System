import assert from 'node:assert/strict';
import test from 'node:test';
import { buildStaffAttendanceSummary } from './staffAttendanceSummary.js';

test('staff attendance summary counts past unmarked working days as absent and off-days as excluded', () => {
  const summary = buildStaffAttendanceSummary({
    monthStart: '2026-12-01',
    today: '2026-12-05',
    logs: [
      { attendanceDate: '2026-12-01', status: 'present' },
      { attendanceDate: '2026-12-03', status: 'half-day' },
    ],
    isOffDay: (date) => date === '2026-12-02',
  });

  assert.deepEqual(summary, {
    month: '2026-12',
    schoolDays: 3,
    presentDays: 1,
    halfDays: 1,
    absentDays: 1,
    percentage: 50,
  });
});

test('today remains pending and does not reduce a staff attendance percentage', () => {
  const summary = buildStaffAttendanceSummary({
    monthStart: '2026-12-05',
    today: '2026-12-05',
    logs: [],
    isOffDay: () => false,
  });

  assert.equal(summary.schoolDays, 0);
  assert.equal(summary.percentage, 0);
});
