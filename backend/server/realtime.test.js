import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import test from 'node:test';
import {
  emitRealtimeEvent,
  emitRealtimeInvalidation,
  realtimeMutationMiddleware,
  setRealtimeServer,
} from './realtime.js';

test('emits module-state invalidations only to authorized role rooms', () => {
  const emissions = [];
  const io = {
    emit: (...args) => emissions.push({ scope: 'all', args }),
    to: (rooms) => ({
      emit: (...args) => emissions.push({ scope: rooms, args }),
    }),
  };
  setRealtimeServer(io);

  emitRealtimeEvent(
    'mgps-erp-module-state:admin-employee-management-list',
    { __moduleStateInvalidation: true },
    ['role:admin', 'role:clerk']
  );

  assert.equal(emissions.length, 1);
  assert.deepEqual(emissions[0].scope, ['role:admin', 'role:clerk']);
  assert.equal(emissions[0].args[0], 'realtime:event');
  assert.deepEqual(emissions[0].args[1].detail, { __moduleStateInvalidation: true });
});

test('emits other sensitive updates as minimal invalidations to selected role rooms', () => {
  const emissions = [];
  setRealtimeServer({
    emit: (...args) => emissions.push({ scope: 'all', args }),
    to: (rooms) => ({
      emit: (...args) => emissions.push({ scope: rooms, args }),
    }),
  });

  emitRealtimeInvalidation('mgps-erp-attendance:updated', ['admin', 'clerk', 'admin']);
  emitRealtimeInvalidation('mgps-timetable-updated', ['admin', 'clerk', 'teacher', 'student']);

  assert.equal(emissions.length, 2);
  assert.deepEqual(emissions[0].scope, ['role:admin', 'role:clerk']);
  assert.deepEqual(emissions[1].scope, [
    'role:admin',
    'role:clerk',
    'role:teacher',
    'role:student',
  ]);
  for (const emission of emissions) {
    assert.equal(emission.args[0], 'realtime:event');
    assert.deepEqual(emission.args[1].detail, { invalidate: true });
  }
});

test('publishes a minimal module invalidation after a successful unannounced write', () => {
  const emissions = [];
  setRealtimeServer({
    emit: (...args) => emissions.push({ scope: 'all', args }),
    to: (rooms) => ({
      emit: (...args) => emissions.push({ scope: rooms, args }),
    }),
  });
  const response = new EventEmitter();
  response.statusCode = 201;

  realtimeMutationMiddleware(
    { method: 'POST', originalUrl: '/api/inventory/items?source=admin' },
    response,
    () => response.emit('finish')
  );

  assert.equal(emissions.length, 1);
  assert.deepEqual(emissions[0].scope, [
    'role:admin',
    'role:clerk',
    'role:teacher',
    'role:student',
    'role:employee',
  ]);
  assert.equal(emissions[0].args[0], 'realtime:event');
  assert.equal(emissions[0].args[1].eventName, 'mgps-erp-data-updated');
  assert.deepEqual(emissions[0].args[1].detail, { module: 'inventory' });
});

test('does not duplicate explicit realtime events or publish failed writes', () => {
  const emissions = [];
  setRealtimeServer({
    emit: (...args) => emissions.push({ scope: 'all', args }),
    to: (rooms) => ({
      emit: (...args) => emissions.push({ scope: rooms, args }),
    }),
  });

  const explicitResponse = new EventEmitter();
  explicitResponse.statusCode = 200;
  realtimeMutationMiddleware(
    { method: 'PATCH', originalUrl: '/api/attendance/settings' },
    explicitResponse,
    () => {
      emitRealtimeEvent('mgps-erp-attendance:updated', { invalidate: true });
      explicitResponse.emit('finish');
    }
  );

  const failedResponse = new EventEmitter();
  failedResponse.statusCode = 500;
  realtimeMutationMiddleware(
    { method: 'DELETE', originalUrl: '/api/inventory/items/123' },
    failedResponse,
    () => failedResponse.emit('finish')
  );

  assert.equal(emissions.length, 1);
  assert.equal(emissions[0].args[1].eventName, 'mgps-erp-attendance:updated');
});

test('does not treat an unrelated notification as a module-data invalidation', () => {
  const emissions = [];
  setRealtimeServer({
    emit: (...args) => emissions.push({ scope: 'all', args }),
    to: (rooms) => ({
      emit: (...args) => emissions.push({ scope: rooms, args }),
    }),
  });
  const response = new EventEmitter();
  response.statusCode = 201;

  realtimeMutationMiddleware(
    { method: 'POST', originalUrl: '/api/assignments' },
    response,
    () => {
      emitRealtimeEvent('mgps-erp-notifications-updated');
      response.emit('finish');
    }
  );

  assert.equal(emissions.length, 2);
  assert.equal(emissions[0].args[1].eventName, 'mgps-erp-notifications-updated');
  assert.equal(emissions[1].args[1].eventName, 'mgps-erp-data-updated');
  assert.deepEqual(emissions[1].args[1].detail, { module: 'assignments' });
});

test('ignores reads and noisy or external-only mutation endpoints', () => {
  const emissions = [];
  setRealtimeServer({
    emit: (...args) => emissions.push(args),
    to: (rooms) => ({
      emit: (...args) => emissions.push({ rooms, args }),
    }),
  });

  for (const request of [
    { method: 'GET', originalUrl: '/api/inventory' },
    { method: 'POST', originalUrl: '/api/ai/chat' },
    { method: 'POST', originalUrl: '/api/notifications/register-token' },
    { method: 'POST', originalUrl: '/api/auth/login' },
    { method: 'POST', originalUrl: '/api/scholarship-exams/students/attempts/123/answers' },
    { method: 'POST', originalUrl: '/api/public/web-results' },
  ]) {
    const response = new EventEmitter();
    response.statusCode = 200;
    realtimeMutationMiddleware(request, response, () => response.emit('finish'));
  }

  assert.equal(emissions.length, 0);
});

test('publishes auth invalidations only for user-management writes', () => {
  const emissions = [];
  setRealtimeServer({
    emit: (...args) => emissions.push(args),
    to: (rooms) => ({
      emit: (...args) => emissions.push({ rooms, args }),
    }),
  });
  const response = new EventEmitter();
  response.statusCode = 201;

  realtimeMutationMiddleware(
    { method: 'POST', originalUrl: '/api/auth/users/admins' },
    response,
    () => response.emit('finish')
  );

  assert.equal(emissions.length, 1);
  assert.equal(emissions[0].args[1].eventName, 'mgps-erp-data-updated');
  assert.deepEqual(emissions[0].args[1].detail, { module: 'auth' });
});
