import assert from 'node:assert/strict';
import test from 'node:test';
import { saveScholarshipStudentSession } from './scholarshipSession.js';

test('waits for scholarship session persistence before returning login data', () => {
  let saveCallback;
  let responseStatus;
  let responsePayload;
  const sessionData = { familyId: 'family-1', enrollmentNumber: 'MGPS-SCH-26-123456' };
  const payload = { student: { enrollmentNumber: sessionData.enrollmentNumber } };
  const request = {
    sessionID: 'test-session-id',
    session: {
      save(callback) {
        saveCallback = callback;
      },
    },
  };
  const response = {
    status(status) {
      responseStatus = status;
      return this;
    },
    json(body) {
      responsePayload = body;
      return this;
    },
  };

  saveScholarshipStudentSession(request, response, sessionData, payload);

  assert.deepEqual(request.session.scholarshipStudent, sessionData);
  assert.equal(responsePayload, undefined);

  saveCallback(null);

  assert.equal(responseStatus, 200);
  assert.equal(responsePayload, payload);
});
