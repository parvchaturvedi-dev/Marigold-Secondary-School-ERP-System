const toCoordinate = (value) => {
  const isBsonNumber =
    value &&
    typeof value === 'object' &&
    ['Double', 'Int32', 'Long', 'Decimal128'].includes(value._bsontype);
  if (
    (!isBsonNumber && typeof value !== 'number' && typeof value !== 'string') ||
    (typeof value === 'string' && !value.trim())
  ) {
    return null;
  }
  const coordinate = Number(value);
  return Number.isFinite(coordinate) ? coordinate : null;
};

export const normalizeAttendanceGeofence = (setting = {}) => {
  const latitude = toCoordinate(setting.geofenceLatitude);
  const longitude = toCoordinate(setting.geofenceLongitude);
  if (
    latitude === null ||
    longitude === null ||
    latitude < -90 ||
    latitude > 90 ||
    longitude < -180 ||
    longitude > 180
  ) {
    return null;
  }
  return { latitude, longitude };
};
