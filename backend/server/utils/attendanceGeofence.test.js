import assert from 'node:assert/strict';
import test from 'node:test';
import mongoose from 'mongoose';
import { normalizeAttendanceGeofence } from './attendanceGeofence.js';

test('normalizes saved numeric-string coordinates for staff clock validation', () => {
  assert.deepEqual(
    normalizeAttendanceGeofence({ geofenceLatitude: '28.6139', geofenceLongitude: '77.2090' }),
    { latitude: 28.6139, longitude: 77.209 }
  );
});

test('normalizes BSON Extended JSON coordinate values from PostgreSQL', () => {
  const { EJSON } = mongoose.mongo.BSON;
  const saved = EJSON.parse(
    EJSON.stringify(
      { geofenceLatitude: 26.80359, geofenceLongitude: 76 },
      { relaxed: false }
    ),
    { relaxed: false }
  );

  assert.deepEqual(normalizeAttendanceGeofence(saved), {
    latitude: 26.80359,
    longitude: 76,
  });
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
