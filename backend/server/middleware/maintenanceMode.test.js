import assert from 'node:assert/strict';
import test from 'node:test';
import {
  isMaintenanceRestrictedRole,
  isMaintenanceStatusRequest,
} from './maintenanceMode.js';

test('maintenance mode restricts only teacher, clerk, and student portals', () => {
  for (const role of ['teacher', 'clerk', 'student']) {
    assert.equal(isMaintenanceRestrictedRole(role), true);
  }

  for (const role of ['admin', 'employee', undefined]) {
    assert.equal(isMaintenanceRestrictedRole(role), false);
  }
});

test('maintenance status polling remains available while portal requests are blocked', () => {
  assert.equal(isMaintenanceStatusRequest({ method: 'GET', path: '/maintenance-mode' }), true);
  assert.equal(isMaintenanceStatusRequest({ method: 'GET', path: '/maintenance-mode/' }), true);
  assert.equal(isMaintenanceStatusRequest({ method: 'PUT', path: '/maintenance-mode' }), false);
  assert.equal(isMaintenanceStatusRequest({ method: 'GET', path: '/dashboard' }), false);
});
