import { createHash, randomBytes } from 'node:crypto';
import { normalizeClassName } from './teacherAccess.js';

export const ATTENDANCE_OVERRIDE_TTL_MS = 15 * 60 * 1000;

export const createAttendanceOverrideToken = () => {
  const token = randomBytes(32).toString('base64url');
  return {
    token,
    tokenHash: createHash('sha256').update(token).digest('hex'),
  };
};

export const hashAttendanceOverrideToken = (token) =>
  createHash('sha256').update(String(token || '')).digest('hex');

export const buildAttendanceOverrideTokenFilter = ({
  token,
  teacherUsername,
  className,
  attendanceDate,
  now = new Date(),
}) => ({
  tokenHash: hashAttendanceOverrideToken(token),
  teacherUsername: String(teacherUsername || '').trim().toUpperCase(),
  classKey: normalizeClassName(className),
  attendanceDate,
  expiresAt: { $gt: now },
  usedAt: null,
  revokedAt: null,
});
