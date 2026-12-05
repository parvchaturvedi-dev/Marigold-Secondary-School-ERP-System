import assert from 'node:assert/strict';
import test from 'node:test';
import AttendanceLog from './AttendanceLog.js';

const createClockLog = (source) =>
  new AttendanceLog({
    entityType: 'employee',
    entityId: 'EMP-01',
    attendanceDate: '2026-12-05',
    scannedAt: new Date('2026-12-05T07:00:00.000Z'),
    status: 'present',
    source,
    action: 'clock-in',
  });

test('employee self-service clock source is accepted by the attendance log schema', () => {
  assert.equal(createClockLog('employee-self').validateSync(), undefined);
  assert.equal(createClockLog('self-service').validateSync(), undefined);
});

test('unknown clock sources are rejected by the attendance log schema', () => {
  assert.equal(createClockLog('unknown-source').validateSync().errors.source.kind, 'enum');
});
