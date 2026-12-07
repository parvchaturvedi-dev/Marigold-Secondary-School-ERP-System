import assert from 'node:assert/strict';
import test from 'node:test';
import { normalizeAttendanceGeofence } from './attendanceGeofence.js';

test('normalizes saved numeric-string coordinates for staff clock validation', () => {
  assert.deepEqual(
    normalizeAttendanceGeofence({ geofenceLatitude: '28.6139', geofenceLongitude: '77.2090' }),
    { latitude: 28.6139, longitude: 77.209 }
  );
});

test('accepts zero coordinates and rejects missing or out-of-range geofences', () => {
  assert.deepEqual(
    normalizeAttendanceGeofence({ geofenceLatitude: 0, geofenceLongitude: 0 }),
    { latitude: 0, longitude: 0 }
  );
  assert.equal(normalizeAttendanceGeofence({ geofenceLatitude: '', geofenceLongitude: 0 }), null);
  assert.equal(normalizeAttendanceGeofence({ geofenceLatitude: 91, geofenceLongitude: 0 }), null);
  assert.equal(normalizeAttendanceGeofence({ geofenceLatitude: true, geofenceLongitude: 0 }), null);
});
