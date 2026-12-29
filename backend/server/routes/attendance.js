import express from 'express';
import rateLimit from 'express-rate-limit';
import AttendanceLog, { ATTENDANCE_LOG_SOURCES } from '../models/AttendanceLog.js';
import AttendanceSetting from '../models/AttendanceSetting.js';
import AttendanceOverrideToken from '../models/AttendanceOverrideToken.js';
import BiometricProfile from '../models/BiometricProfile.js';
import FraudAlert from '../models/FraudAlert.js';
import ModuleState from '../models/ModuleState.js';
import StaffAttendanceChallenge from '../models/StaffAttendanceChallenge.js';
import StaffFaceTemplate from '../models/StaffFaceTemplate.js';
import User from '../models/User.js';
import { isMongoConnected } from '../db.js';
import { requireRole } from '../middleware/auth.js';
import { emitRealtimeInvalidation } from '../realtime.js';
import { createNotification } from '../utils/notify.js';
import {
  createAttendanceChallengeToken,
  decryptFaceDescriptor,
  encryptFaceDescriptor,
  FACE_MATCH_DISTANCE,
  faceDescriptorDistance,
  hashAttendanceChallengeToken,
  isFaceTemplateEncryptionConfigured,
  normalizeFaceDescriptor,
} from '../utils/staffFaceSecurity.js';
import {
  classNameRegex,
  getClassTeacherClassName,
  isAssignedClassTeacher,
  isValidDateKey,
  normalizeClassName,
} from '../utils/teacherAccess.js';
import { buildStaffAttendanceSummary } from '../utils/staffAttendanceSummary.js';
import { normalizeAttendanceGeofence } from '../utils/attendanceGeofence.js';
import {
  ATTENDANCE_OVERRIDE_TTL_MS,
  buildAttendanceOverrideTokenFilter,
  createAttendanceOverrideToken,
} from '../utils/attendanceOverrideToken.js';

const router = express.Router();
export const staffAttendancePublicRoutes = express.Router();
const STUDENTS_NAMESPACE = 'admin-student-management-students';
const TEACHERS_NAMESPACE = 'admin-teacher-management-list';
const CLERKS_NAMESPACE = 'admin-clerk-management-list';
const DEFAULT_ATTENDANCE_TIMEZONE = 'Asia/Kolkata';
const eventName = 'mgps-erp-attendance:updated';
const minimalTeacherRosterEntry = (person) => ({
  entityType: person.entityType,
  entityId: person.entityId,
  admissionNumber: person.admissionNumber,
  displayName: person.displayName,
  className: person.className,
  section: person.section,
  rollNo: person.rollNo,
});

const ensureMongo = (_request, response, next) => {
  if (!isMongoConnected()) {
    response.status(503).json({
      message: 'Data service is not connected. Please restart the API server or contact support.',
    });
    return;
  }

  next();
};

const dateKeyInTimezone = (date, timezone = DEFAULT_ATTENDANCE_TIMEZONE) => {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: timezone || DEFAULT_ATTENDANCE_TIMEZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(date);
  const getPart = (type) => parts.find((part) => part.type === type)?.value || '';
  return `${getPart('year')}-${getPart('month')}-${getPart('day')}`;
};
const todayKey = (timezone = DEFAULT_ATTENDANCE_TIMEZONE) => dateKeyInTimezone(new Date(), timezone);
const clean = (value = '') => String(value || '').trim();
const upper = (value = '') => clean(value).toUpperCase();
const toNumber = (value) => {
  if (value === null || value === undefined || (typeof value === 'string' && !value.trim())) {
    return null;
  }
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
};
const normalizeBssid = (value = '') => upper(value).replace(/-/g, ':');

const haversineDistanceMeters = (pointA = {}, pointB = {}) => {
  const lat1 = toNumber(pointA.latitude);
  const lon1 = toNumber(pointA.longitude);
  const lat2 = toNumber(pointB.latitude);
  const lon2 = toNumber(pointB.longitude);
  if ([lat1, lon1, lat2, lon2].some((value) => value === null)) return Number.POSITIVE_INFINITY;

  const radius = 6371000;
  const toRadians = (degree) => (degree * Math.PI) / 180;
  const deltaLat = toRadians(lat2 - lat1);
  const deltaLon = toRadians(lon2 - lon1);
  const a =
    Math.sin(deltaLat / 2) ** 2 +
    Math.cos(toRadians(lat1)) * Math.cos(toRadians(lat2)) * Math.sin(deltaLon / 2) ** 2;
  return 2 * radius * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
};

const logFraudAlert = async (request, reason, payload = {}, severity = 'high') =>
  FraudAlert.create({
    username: request.auth?.username || '',
    role: request.auth?.role || '',
    sessionId: request.sessionID || '',
    deviceId: clean(payload.deviceId || request.body?.deviceId),
    reason,
    severity,
    payload,
  }).catch((error) => {
    console.error('[attendance:fraud-alert]', {
      reason,
      name: error.name,
      code: error.code,
    });
  });

const parseMinutes = (value = '00:00') => {
  const [hours = 0, minutes = 0] = String(value).split(':').map((part) => Number(part) || 0);
  return hours * 60 + minutes;
};

const getLocalMinutes = (date = new Date(), timezone = 'Asia/Kolkata') => {
  const parts = new Intl.DateTimeFormat('en-GB', {
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
    timeZone: timezone || 'Asia/Kolkata',
  }).formatToParts(date);
  const hour = Number(parts.find((part) => part.type === 'hour')?.value || 0);
  const minute = Number(parts.find((part) => part.type === 'minute')?.value || 0);
  return hour * 60 + minute;
};

const resolveStatus = (setting = {}, scannedAt = new Date()) => {
  const scanMinutes = getLocalMinutes(scannedAt, setting.timezone);
  if (scanMinutes <= parseMinutes(setting.presentUntil)) return 'present';
  if (scanMinutes <= parseMinutes(setting.halfDayUntil)) return 'half-day';
  if (scanMinutes <= parseMinutes(setting.closeAfter)) return 'half-day';
  return 'closed';
};

const getSettings = () =>
  AttendanceSetting.findOneAndUpdate(
    { key: 'default' },
    { $setOnInsert: { key: 'default' } },
    { new: true, upsert: true, setDefaultsOnInsert: true }
  ).lean();

// Returns true when `dateKey` (YYYY-MM-DD) is a holiday / off day for the given
// group ('student' | 'teacher'), because it is outside the group's session
// range, falls on a recurring weekly-off weekday, or matches a declared off day
// whose scope covers the group. Weekday is computed in local time.
const isOffDay = (dateKey, group, setting = {}) => {
  const key = clean(dateKey);
  if (!key) return false;

  const sessionStart = clean(
    group === 'teacher' ? setting.teacherSessionStart : setting.studentSessionStart
  );
  const sessionEnd = clean(
    group === 'teacher' ? setting.teacherSessionEnd : setting.studentSessionEnd
  );
  if (sessionStart && key < sessionStart) return true;
  // Older settings may contain an end date before the start date. Ignore that
  // invalid end boundary so it cannot incorrectly close the active session.
  if (sessionEnd && (!sessionStart || sessionEnd >= sessionStart) && key > sessionEnd) return true;

  const weeklyOffDays = Array.isArray(
    group === 'teacher' ? setting.teacherWeeklyOffDays : setting.studentWeeklyOffDays
  )
    ? group === 'teacher'
      ? setting.teacherWeeklyOffDays
      : setting.studentWeeklyOffDays
    : [];
  const weekday = new Date(`${key}T00:00:00.000Z`).getUTCDay();
  if (weeklyOffDays.map(Number).includes(weekday)) return true;

  const offDays = Array.isArray(setting.offDays) ? setting.offDays : [];
  return offDays.some(
    (entry) =>
      clean(entry?.date) === key &&
      (entry?.scope === 'both' || entry?.scope === group)
  );
};

const validateAttendanceExecution = async (request, response, next) => {
  const setting = await getSettings();
  request.attendanceSetting = setting;
  request.serverTimestamp = new Date();

  const metadata = request.body?.metadata || {};
  const mockLocation = request.body?.isMockLocation === true || metadata.isMockLocation === true || metadata.mockLocation === true;
  if (mockLocation) {
    await logFraudAlert(request, 'Mock location provider detected.', request.body, 'critical');
    if (request.session) request.session.fraudBlacklisted = true;
    response.status(403).json({ message: 'Mock location provider detected. Session blacklisted.' });
    return;
  }

  const latitude = toNumber(request.body?.gpsLatitude ?? request.body?.latitude ?? metadata.latitude);
  const longitude = toNumber(request.body?.gpsLongitude ?? request.body?.longitude ?? metadata.longitude);
  const schoolFence = normalizeAttendanceGeofence(setting);
  const action = clean(request.body?.action).toLowerCase();
  const source = clean(request.body?.source).toLowerCase();
  // Any non-admin write must clear the geofence — closes the QR-scan bypass
  // where a teacher POSTed source:"qr" and skipped the fence entirely.
  const isSelfService =
    request.auth?.role !== 'admin' ||
    ['clock-in', 'clock-out'].includes(action) ||
    ['self-service', 'teacher-mobile', 'clerk-self', 'employee-self'].includes(source) ||
    request.body?.requiresGeofence === true;

  // Staff self clock-in / clock-out MUST happen inside the school boundary.
  // Guard both directions: if the admin hasn't configured the fence yet, refuse
  // instead of silently letting people clock from anywhere.
  if (isSelfService) {
    if (!schoolFence) {
      response.status(400).json({
        message: 'School location is not configured. Ask an admin to set the geofence in Attendance settings.',
      });
      return;
    }
    if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) {
      response.status(403).json({ message: 'Location is required. Enable GPS and try again.' });
      return;
    }
    if (latitude < -90 || latitude > 90 || longitude < -180 || longitude > 180) {
      response.status(400).json({ message: 'GPS coordinates are invalid. Check location services and try again.' });
      return;
    }
    const distance = haversineDistanceMeters(
      { latitude, longitude },
      schoolFence
    );
    const allowed = Number(setting.geofenceRadiusMeters || 50);
    if (distance > allowed) {
      const label = action === 'clock-out' ? 'clock out' : 'clock in';
      // Best-effort alert to admins that a staff member tried to clock in/out
      // from outside the campus boundary. Never let notify failure change the
      // response — the fence rejection below is what the client acts on.
      const breachRole = request.auth?.role || 'staff';
      findDirectoryPerson({ entityType: breachRole, entityId: request.auth?.username })
        .then((breachPerson) => {
          const personName = breachPerson?.displayName || request.auth?.username || 'A staff member';
          return createNotification({
            title: 'Attendance Boundary Alert',
            description: `${personName} (${breachRole}) tried to ${label} ~${Math.round(distance)}m away from campus (allowed ${allowed}m).`,
            type: 'general',
            linkPage: 'Attendance',
            recipientRole: 'admin',
          });
        })
        .catch(() => {});
      response.status(403).json({
        message: `You are ${Math.round(distance)}m away from the school. You can only ${label} within ${allowed}m of the campus.`,
        distanceMeters: Math.round(distance),
        allowedMeters: allowed,
      });
      return;
    }
    request.geofenceDistanceMeters = Math.round(distance);
  }

  const incomingBssid = normalizeBssid(request.body?.wifiBssid || metadata.wifiBssid);
  const authorizedBssid = normalizeBssid(setting.authorizedWifiBssid);
  if (authorizedBssid && incomingBssid && incomingBssid !== authorizedBssid) {
    response.status(403).json({ message: 'Unauthorized school WiFi router.' });
    return;
  }

  if (setting.enforceReceptionQr && request.body?.receptionQrVerified === false) {
    response.status(403).json({ message: 'Reception QR verification is required.' });
    return;
  }

  next();
};

const readStateArray = async (namespace) => {
  const record = await ModuleState.findOne({ namespace }).lean();
  return Array.isArray(record?.value) ? record.value : [];
};

const normalizeStudent = (student = {}, index = 0) => {
  const raw = student.rawProfile || {};
  const admissionNumber = upper(student.admissionNumber || student.id || raw.admissionNumber);
  const displayName = clean(student.displayName || student.name || raw.studentName || `Student ${index + 1}`);
  const className = clean(student.className || student.class || raw.targetClass);
  return {
    entityType: 'student',
    entityId: admissionNumber,
    admissionNumber,
    displayName,
    className,
    section: clean(student.section || raw.section),
    rollNo: Number(student.rollNo || raw.rollNo || index + 1),
    fatherName: clean(student.fatherName || raw.fatherName),
    motherName: clean(student.motherName || raw.motherName),
    mobileNumber: clean(student.guardianPhone || student.mobile || raw.guardianMobile || raw.mobileNo),
  };
};

const normalizeStaffRecord = (person = {}, role = 'teacher', index = 0) => {
  const profile = person.profile || {};
  const source = profile.teacherProfile || profile.clerkProfile || profile.employeeProfile || person;
  const entityId = upper(person.username || source.id || source.empId || `${role}-${index + 1}`);
  return {
    entityType: role,
    entityId,
    admissionNumber: '',
    displayName: clean(person.displayName || source.displayName || source.name || entityId),
    designation: clean(source.designation || source.role || role),
    className: clean(source.assignedClassTeacherFor || ''),
    section: clean(source.section || ''),
    rollNo: index + 1,
    fatherName: '',
    motherName: '',
    mobileNumber: clean(profile.mobile || source.mobile || source.phone),
    joinDate: clean(
      source.dateOfJoining ||
        source.joiningDate ||
        source.joinDate ||
        source.doj ||
        profile.dateOfJoining ||
        ''
    ),
  };
};

const listDirectory = async () => {
  const [students, teachers, clerks, employees, admins] = await Promise.all([
    readStateArray(STUDENTS_NAMESPACE),
    readStateArray(TEACHERS_NAMESPACE),
    readStateArray(CLERKS_NAMESPACE),
    readStateArray('admin-employee-management-list'),
    User.find({ role: 'admin' }).lean(),
  ]);

  return [
    ...students.map(normalizeStudent).filter((item) => item.entityId),
    ...teachers.map((item, index) => normalizeStaffRecord(item, 'teacher', index)).filter((item) => item.entityId),
    ...clerks.map((item, index) => normalizeStaffRecord(item, 'clerk', index)).filter((item) => item.entityId),
    ...employees.map((item, index) => normalizeStaffRecord(item, 'employee', index)).filter((item) => item.entityId),
    ...admins.map((item, index) => normalizeStaffRecord(item, 'admin', index)).filter((item) => item.entityId),
  ];
};

const parseQrPayload = (payload = '') => {
  if (typeof payload === 'object' && payload) return payload;
  const value = clean(payload);
  if (!value) return {};

  try {
    return JSON.parse(value);
  } catch {
    const lines = value.split(/\r?\n/);
    return lines.reduce((acc, line) => {
      const [key, ...rest] = line.split(':');
      if (!key || !rest.length) return acc;
      acc[key.trim().toLowerCase().replace(/[^a-z0-9]+/g, '')] = rest.join(':').trim();
      return acc;
    }, {});
  }
};

const findDirectoryPerson = async ({ entityType = '', entityId = '', admissionNumber = '', qrPayload = '' }) => {
  const parsedQr = parseQrPayload(qrPayload);
  const lookupId = upper(
    entityId ||
      admissionNumber ||
      parsedQr.entityId ||
      parsedQr.admissionNumber ||
      parsedQr.admNo ||
      parsedQr.admno ||
      parsedQr['admno'] ||
      parsedQr.empId ||
      parsedQr.empid
  );
  const lookupType = clean(entityType || parsedQr.entityType || parsedQr.type).toLowerCase();
  const directory = await listDirectory();

  return directory.find((person) => {
    const matchesType = !lookupType || person.entityType === lookupType;
    const matchesId = person.entityId === lookupId || person.admissionNumber === lookupId;
    return matchesType && lookupId && matchesId;
  });
};

const buildLogPayload = (person, body, status, setting, scannedAt) => ({
  entityType: person.entityType,
  entityId: person.entityId,
  displayName: person.displayName,
  className: person.className,
  section: person.section,
  admissionNumber: person.admissionNumber,
  fatherName: person.fatherName,
  motherName: person.motherName,
  mobileNumber: person.mobileNumber,
  attendanceDate: clean(body.attendanceDate) || dateKeyInTimezone(scannedAt, setting.timezone),
  scannedAt,
  // clockInAt / clockOutAt only apply to staff clock flows; omit the keys
  // entirely for scans/registers so a full-document update never nulls them.
  ...(body.clockInAt !== undefined ? { clockInAt: body.clockInAt } : {}),
  ...(body.clockOutAt !== undefined ? { clockOutAt: body.clockOutAt } : {}),
  status,
  source: body.source,
  deviceId: clean(body.deviceId),
  deviceType: clean(body.deviceType),
  gpsLatitude: toNumber(body.gpsLatitude ?? body.latitude),
  gpsLongitude: toNumber(body.gpsLongitude ?? body.longitude),
  wifiBssid: normalizeBssid(body.wifiBssid),
  action: clean(body.action) || 'scan',
  note: clean(body.note),
  recordedBy: clean(body.recordedBy),
  audit: {
    presentUntil: setting.presentUntil,
    halfDayUntil: setting.halfDayUntil,
    closeAfter: setting.closeAfter,
    timezone: setting.timezone,
    geofenceDistanceMeters: body.geofenceDistanceMeters,
    serverTimestampApplied: true,
  },
});

const getPeriodRange = (period = 'monthly', timezone = DEFAULT_ATTENDANCE_TIMEZONE) => {
  const [year, month, day] = todayKey(timezone).split('-').map(Number);
  const now = new Date(Date.UTC(year, month - 1, day));
  const start = new Date(now);
  if (period === 'weekly') start.setUTCDate(now.getUTCDate() - 6);
  else if (period === 'yearly') start.setUTCMonth(now.getUTCMonth() - 11);
  else start.setUTCDate(now.getUTCDate() - 30);
  return start.toISOString().slice(0, 10);
};

router.use(ensureMongo);
staffAttendancePublicRoutes.use(ensureMongo);
staffAttendancePublicRoutes.use((_request, response, next) => {
  response.set('Cache-Control', 'no-store');
  next();
});

const challengeRateLimit = rateLimit({
  windowMs: 60 * 1000,
  limit: 12,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  message: { message: 'Too many attendance verification attempts. Wait a minute and try again.' },
});
staffAttendancePublicRoutes.use(challengeRateLimit);

const lookupChallenge = async (token, actions = ['clock-in', 'clock-out']) => {
  const tokenHash = hashAttendanceChallengeToken(token);
  if (!tokenHash) return null;
  return StaffAttendanceChallenge.findOne({
    tokenHash,
    action: { $in: actions },
    usedAt: null,
    expiresAt: { $gt: new Date() },
    failedAttempts: { $lt: 5 },
  }).lean();
};

staffAttendancePublicRoutes.post('/face-registration/preview', async (request, response) => {
  const challenge = await lookupChallenge(request.body?.token, ['face-registration']);
  if (!challenge) {
    response.status(410).json({ message: 'This face-registration QR is expired or has already been used.' });
    return;
  }
  const person = await findDirectoryPerson({
    entityType: challenge.entityType,
    entityId: challenge.entityId,
  });
  if (!person) {
    response.status(404).json({ message: 'The staff profile linked to this QR is no longer available.' });
    return;
  }
  response.set('Cache-Control', 'no-store');
  response.json({
    displayName: person.displayName,
    role: challenge.entityType,
    expiresAt: challenge.expiresAt,
  });
});

staffAttendancePublicRoutes.post(
  '/face-registration/verify',
  async (request, response, next) => {
    const challenge = await lookupChallenge(request.body?.token, ['face-registration']);
    if (!challenge) {
      response.status(410).json({ message: 'This face-registration QR is expired or has already been used.' });
      return;
    }
    request.faceRegistrationChallenge = challenge;
    next();
  },
  async (request, response) => {
    const challenge = request.faceRegistrationChallenge;
    if (request.body?.consent !== true) {
      response.status(400).json({ message: 'Staff consent is required before face registration.' });
      return;
    }
    const descriptor = normalizeFaceDescriptor(request.body?.descriptor);
    if (!descriptor) {
      response.status(400).json({ message: 'A valid face scan is required. Please try again.' });
      return;
    }
    if (!Number.isInteger(Number(request.body?.blinkCount)) || Number(request.body.blinkCount) < 3) {
      response.status(400).json({ message: 'Face registration requires at least three detected blinks.' });
      return;
    }
    if (!isFaceTemplateEncryptionConfigured()) {
      response.status(503).json({ message: 'Face attendance is not configured. Contact the administrator.' });
      return;
    }

    const person = await findDirectoryPerson({
      entityType: challenge.entityType,
      entityId: challenge.entityId,
    });
    if (!person) {
      response.status(404).json({ message: 'The staff profile linked to this QR is no longer available.' });
      return;
    }
    const existing = await StaffFaceTemplate.findOne({
      entityType: person.entityType,
      entityId: person.entityId,
    }).select('_id').lean();
    if (existing) {
      response.status(409).json({
        message: 'This staff member already has a face registration. Revoke it before registering again.',
      });
      return;
    }

    const now = new Date();
    const claimedChallenge = await StaffAttendanceChallenge.findOneAndUpdate(
      {
        _id: challenge._id,
        action: 'face-registration',
        usedAt: null,
        expiresAt: { $gt: now },
        failedAttempts: { $lt: 5 },
      },
      { $set: { usedAt: now } },
      { new: true }
    ).lean();
    if (!claimedChallenge) {
      response.status(410).json({ message: 'This face-registration QR is expired or has already been used.' });
      return;
    }

    try {
      await StaffFaceTemplate.create({
        ...person,
        ...encryptFaceDescriptor(descriptor),
        consentAt: now,
        consentVersion: 'staff-face-attendance-v1',
        enrolledBy: challenge.issuedBy,
        isActive: true,
      });
    } catch (error) {
      if (error?.code !== 11000) throw error;
      response.status(409).json({
        message: 'This staff member already has a face registration. Refresh the staff list and try again.',
      });
      return;
    }

    emitRealtimeInvalidation(eventName, ['admin', 'clerk']);
    response.status(201).json({
      message: 'Face registered securely. No photo or video was stored.',
      displayName: person.displayName,
    });
  }
);

staffAttendancePublicRoutes.post('/preview', async (request, response) => {
  const challenge = await lookupChallenge(request.body?.token);
  if (!challenge) {
    response.status(410).json({ message: 'This attendance QR is expired or has already been used.' });
    return;
  }
  const person = await findDirectoryPerson({
    entityType: challenge.entityType,
    entityId: challenge.entityId,
  });
  if (!person) {
    response.status(404).json({ message: 'The staff profile linked to this QR is no longer available.' });
    return;
  }
  response.set('Cache-Control', 'no-store');
  response.json({
    displayName: person.displayName,
    role: challenge.entityType,
    action: challenge.action,
    expiresAt: challenge.expiresAt,
  });
});

const loadStaffAttendanceChallenge = async (request, response, next) => {
  const challenge = await lookupChallenge(request.body?.token);
  if (!challenge) {
    response.status(410).json({ message: 'This attendance QR is expired or has already been used.' });
    return;
  }
  request.staffAttendanceChallenge = challenge;
  request.body.action = challenge.action;
  request.body.source = 'face-qr';
  next();
};

staffAttendancePublicRoutes.post(
  '/verify',
  loadStaffAttendanceChallenge,
  validateAttendanceExecution,
  async (request, response) => {
    const challenge = request.staffAttendanceChallenge;
    const setting = request.attendanceSetting || (await getSettings());
    const descriptor = normalizeFaceDescriptor(request.body?.descriptor);
    if (!descriptor) {
      response.status(400).json({ message: 'A valid face scan is required. Please try again.' });
      return;
    }
    if (!Number.isInteger(Number(request.body?.blinkCount)) || Number(request.body.blinkCount) < 3) {
      response.status(400).json({ message: 'Please complete at least three eye blinks during the 10-second scan.' });
      return;
    }
    if (!isFaceTemplateEncryptionConfigured()) {
      response.status(503).json({ message: 'Face attendance is not configured. Contact the administrator.' });
      return;
    }

    const template = await StaffFaceTemplate.findOne({
      entityType: challenge.entityType,
      entityId: challenge.entityId,
      isActive: true,
    }).lean();
    if (!template) {
      response.status(403).json({ message: 'This staff member has not registered a face template.' });
      return;
    }
    let enrolledDescriptor;
    try {
      enrolledDescriptor = decryptFaceDescriptor(template);
    } catch (error) {
      console.error('[attendance:face-template-decrypt]', {
        name: error.name,
        code: error.code,
      });
      response.status(503).json({
        message: 'The saved face template could not be decrypted. Confirm the face-template encryption key is unchanged.',
      });
      return;
    }
    const distance = faceDescriptorDistance(descriptor, enrolledDescriptor);
    if (distance > FACE_MATCH_DISTANCE) {
      await StaffAttendanceChallenge.updateOne(
        {
          _id: challenge._id,
          usedAt: null,
          expiresAt: { $gt: new Date() },
          failedAttempts: { $lt: 5 },
        },
        { $inc: { failedAttempts: 1 } }
      );
      response.status(403).json({ message: 'Face did not match the selected staff member. Try again.' });
      return;
    }

    const person = await findDirectoryPerson({
      entityType: challenge.entityType,
      entityId: challenge.entityId,
    });
    if (!person) {
      response.status(404).json({ message: 'The staff profile linked to this QR is no longer available.' });
      return;
    }

    const now = request.serverTimestamp || new Date();
    const attendanceDate = todayKey(setting.timezone);
    if (isOffDay(attendanceDate, 'teacher', setting)) {
      response.status(409).json({ message: 'Today is a holiday. Attendance is closed.' });
      return;
    }

    const isClockOut = challenge.action === 'clock-out';
    const existing = await AttendanceLog.findOne({
      entityType: person.entityType,
      entityId: person.entityId,
      attendanceDate,
    }).lean();
    if (isClockOut && !existing?.clockInAt) {
      response.status(409).json({ message: 'Please clock in first.' });
      return;
    }
    if (isClockOut && existing?.clockOutAt) {
      response.status(409).json({ message: 'You have already clocked out today.' });
      return;
    }
    if (!isClockOut && existing?.clockInAt) {
      response.status(409).json({ message: 'You have already clocked in today.' });
      return;
    }

    const claimedChallenge = await StaffAttendanceChallenge.findOneAndUpdate(
      {
        _id: challenge._id,
        usedAt: null,
        expiresAt: { $gt: now },
        failedAttempts: { $lt: 5 },
      },
      { $set: { usedAt: now } },
      { new: true }
    ).lean();
    if (!claimedChallenge) {
      response.status(410).json({ message: 'This attendance QR is expired or has already been used.' });
      return;
    }

    const status = isClockOut
      ? existing.status || 'present'
      : (resolveStatus(setting, now) === 'closed' ? 'half-day' : resolveStatus(setting, now));
    const clockFields = isClockOut
      ? { clockInAt: existing.clockInAt, clockOutAt: now }
      : { clockInAt: now, clockOutAt: existing?.clockOutAt || null };
    const logPayload = buildLogPayload(
      person,
      {
        ...request.body,
        source: 'face-qr',
        action: challenge.action,
        attendanceDate,
        status,
        recordedBy: 'face-qr',
        geofenceDistanceMeters: request.geofenceDistanceMeters,
        ...clockFields,
      },
      status,
      setting,
      now
    );

    let log;
    try {
      log = await AttendanceLog.findOneAndUpdate(
        {
          entityType: person.entityType,
          entityId: person.entityId,
          attendanceDate,
          ...(isClockOut
            ? { clockInAt: { $ne: null }, clockOutAt: null }
            : { clockInAt: null }),
        },
        logPayload,
        { new: true, upsert: !isClockOut, setDefaultsOnInsert: true }
      );
    } catch (error) {
      if (error?.code !== 11000) throw error;
      response.status(409).json({
        message: isClockOut ? 'You have already clocked out today.' : 'You have already clocked in today.',
      });
      return;
    }
    if (!log) {
      response.status(409).json({
        message: isClockOut ? 'You have already clocked out today.' : 'Please clock in first.',
      });
      return;
    }

    emitRealtimeInvalidation(eventName, ['admin', 'clerk', 'teacher', 'employee']);
    response.json({
      message: isClockOut ? 'Clock-out recorded.' : 'Clock-in recorded.',
      displayName: person.displayName,
      action: challenge.action,
      attendanceDate,
      clockAt: now.toISOString(),
      status,
    });
  }
);

router.get('/settings', requireRole('admin', 'clerk', 'teacher', 'employee'), async (_request, response) => {
  response.json(await getSettings());
});

// Normalizes an incoming set of weekday numbers (0=Sun..6=Sat), dropping
// anything out of range or non-numeric and de-duplicating.
const normalizeWeeklyOffDays = (value) => {
  if (!Array.isArray(value)) return [];
  const seen = new Set();
  for (const item of value) {
    const day = Number(item);
    if (Number.isInteger(day) && day >= 0 && day <= 6) seen.add(day);
  }
  return Array.from(seen).sort((a, b) => a - b);
};

// Normalizes declared off/holiday days to the stored shape.
const normalizeOffDays = (value) => {
  if (!Array.isArray(value)) return [];
  return value
    .map((entry) => {
      const date = normalizeDateKey(entry?.date);
      const scope = ['student', 'teacher', 'both'].includes(entry?.scope)
        ? entry.scope
        : 'both';
      return { date, scope, reason: clean(entry?.reason) };
    })
    .filter((entry) => entry.date);
};

// A session START date may only be changed while the currently-saved value is
// empty OR still in the future. Once it is today or past, it is locked.
// Returns the value to persist, or a { locked } marker on an illegal change.
const resolveSessionStart = (savedValue, incomingValue, today) => {
  const saved = clean(savedValue);
  const provided = incomingValue !== undefined && incomingValue !== null;
  const incoming = normalizeDateKey(incomingValue);
  const changed = provided && incoming !== saved;
  const isLocked = Boolean(saved) && saved <= today;
  if (changed && isLocked) return { locked: true, value: saved };
  if (!provided) return { locked: false, value: saved };
  return { locked: false, value: incoming };
};

router.put('/settings', requireRole('admin'), async (request, response) => {
  const current = await getSettings();
  const today = todayKey(current.timezone);

  const studentStart = resolveSessionStart(
    current.studentSessionStart,
    request.body.studentSessionStart,
    today
  );
  if (studentStart.locked) {
    response.status(400).json({
      message: 'The student session start date can no longer be changed because it has already begun.',
    });
    return;
  }
  const teacherStart = resolveSessionStart(
    current.teacherSessionStart,
    request.body.teacherSessionStart,
    today
  );
  if (teacherStart.locked) {
    response.status(400).json({
      message: 'The teacher session start date can no longer be changed because it has already begun.',
    });
    return;
  }

  const studentEnd =
    request.body.studentSessionEnd !== undefined
      ? normalizeDateKey(request.body.studentSessionEnd)
      : clean(current.studentSessionEnd);
  if (studentStart.value && studentEnd && studentEnd < studentStart.value) {
    response.status(400).json({
      message: 'Student session end date must be on or after its start date.',
    });
    return;
  }

  const teacherEnd =
    request.body.teacherSessionEnd !== undefined
      ? normalizeDateKey(request.body.teacherSessionEnd)
      : clean(current.teacherSessionEnd);
  if (teacherStart.value && teacherEnd && teacherEnd < teacherStart.value) {
    response.status(400).json({
      message: 'Teacher session end date must be on or after its start date.',
    });
    return;
  }

  const geofenceLatitude = toNumber(request.body.geofenceLatitude);
  const geofenceLongitude = toNumber(request.body.geofenceLongitude);
  if ((geofenceLatitude === null) !== (geofenceLongitude === null)) {
    response.status(400).json({
      message: 'Enter both school geofence coordinates, or clear both fields to disable the geofence.',
    });
    return;
  }
  if (
    geofenceLatitude !== null &&
    (geofenceLatitude < -90 ||
      geofenceLatitude > 90 ||
      geofenceLongitude < -180 ||
      geofenceLongitude > 180)
  ) {
    response.status(400).json({ message: 'School geofence coordinates are outside valid GPS ranges.' });
    return;
  }

  const setting = await AttendanceSetting.findOneAndUpdate(
    { key: 'default' },
    {
      presentUntil: clean(request.body.presentUntil) || '08:30',
      halfDayUntil: clean(request.body.halfDayUntil) || '10:30',
      closeAfter: clean(request.body.closeAfter) || '11:00',
      timezone: clean(request.body.timezone) || 'Asia/Kolkata',
      allowTeacherQrScan: request.body.allowTeacherQrScan !== false,
      schoolAddress: clean(request.body.schoolAddress),
      geofenceLatitude,
      geofenceLongitude,
      geofenceRadiusMeters: Math.max(25, Number(request.body.geofenceRadiusMeters) || 100),
      authorizedWifiBssid: normalizeBssid(request.body.authorizedWifiBssid),
      enforceReceptionQr: request.body.enforceReceptionQr === true,
      studentSessionStart: studentStart.value,
      studentSessionEnd: studentEnd,
      teacherSessionStart: teacherStart.value,
      teacherSessionEnd: teacherEnd,
      studentWeeklyOffDays:
        request.body.studentWeeklyOffDays !== undefined
          ? normalizeWeeklyOffDays(request.body.studentWeeklyOffDays)
          : normalizeWeeklyOffDays(current.studentWeeklyOffDays),
      teacherWeeklyOffDays:
        request.body.teacherWeeklyOffDays !== undefined
          ? normalizeWeeklyOffDays(request.body.teacherWeeklyOffDays)
          : normalizeWeeklyOffDays(current.teacherWeeklyOffDays),
      offDays:
        request.body.offDays !== undefined
          ? normalizeOffDays(request.body.offDays)
          : normalizeOffDays(current.offDays),
      updatedBy: request.auth.username,
    },
    { new: true, upsert: true, setDefaultsOnInsert: true }
  );

  emitRealtimeInvalidation(eventName, ['admin', 'clerk', 'teacher', 'employee']);
  response.json(setting);
});

router.get('/directory', requireRole('admin', 'clerk', 'teacher'), async (request, response) => {
  let type = clean(request.query.type).toLowerCase();
  let className = clean(request.query.className);
  let teacherClassName = '';

  if (request.auth.role === 'teacher') {
    teacherClassName = getClassTeacherClassName(request.auth);
    if (!teacherClassName) {
      response.status(403).json({ message: 'Attendance directory is limited to class teachers.' });
      return;
    }
    if (className && !isAssignedClassTeacher(request.auth, className)) {
      response.status(403).json({ message: 'You are not allotted to this class.' });
      return;
    }
    if (type && type !== 'all' && type !== 'student') {
      response.status(403).json({ message: 'Teachers can only view students in their assigned class.' });
      return;
    }
    type = 'student';
    className = teacherClassName;
  }

  const directory = await listDirectory();
  const biometricQuery = {};
  if (type && type !== 'all') biometricQuery.entityType = type;
  if (className) biometricQuery.className = className;
  const biometrics = await BiometricProfile.find(biometricQuery)
    .select('entityType entityId isActive')
    .lean();
  const biometricByKey = new Map(biometrics.map((item) => [`${item.entityType}:${item.entityId}`, item]));
  const rows = directory
    .filter((item) => !type || type === 'all' || item.entityType === type)
    .filter((item) => !className || normalizeClassName(item.className) === normalizeClassName(className))
    .filter(
      (item) =>
        request.auth.role !== 'teacher' ||
        (item.entityType === 'student' &&
          normalizeClassName(item.className) === normalizeClassName(teacherClassName))
    )
    .map((item) =>
      request.auth.role === 'teacher'
        ? minimalTeacherRosterEntry(item)
        : {
            ...item,
            biometric: biometricByKey.get(`${item.entityType}:${item.entityId}`) || null,
          }
    );

  response.json({ rows });
});

router.post('/face-registration-challenges', requireRole('admin', 'clerk'), async (request, response) => {
  if (!isFaceTemplateEncryptionConfigured()) {
    response.status(503).json({ message: 'Face attendance is not configured. Contact the administrator.' });
    return;
  }
  const entityType = clean(request.body?.entityType).toLowerCase();
  const entityId = upper(request.body?.entityId);
  if (!['teacher', 'clerk', 'employee'].includes(entityType) || !entityId) {
    response.status(400).json({ message: 'A valid staff type and ID are required.' });
    return;
  }
  const person = await findDirectoryPerson({ entityType, entityId });
  if (!person) {
    response.status(404).json({ message: 'The selected staff profile was not found.' });
    return;
  }
  const template = await StaffFaceTemplate.findOne({
    entityType,
    entityId: person.entityId,
    isActive: true,
  }).select('_id').lean();
  if (template) {
    response.status(409).json({
      message: 'This staff member already has a face registration. Revoke it before registering again.',
    });
    return;
  }

  const token = createAttendanceChallengeToken();
  const now = new Date();
  const expiresAt = new Date(now.getTime() + 60 * 1000);
  await StaffAttendanceChallenge.updateMany(
    {
      entityType,
      entityId: person.entityId,
      action: 'face-registration',
      usedAt: null,
      expiresAt: { $gt: now },
    },
    { $set: { usedAt: now } }
  );
  await StaffAttendanceChallenge.create({
    tokenHash: hashAttendanceChallengeToken(token),
    entityType,
    entityId: person.entityId,
    action: 'face-registration',
    issuedBy: request.auth.username,
    expiresAt,
  });
  response.set('Cache-Control', 'no-store');
  response.status(201).json({
    token,
    expiresAt,
    displayName: person.displayName,
    role: entityType,
  });
});

router.get('/face-templates', requireRole('admin', 'clerk'), async (_request, response) => {
  const [directory, templates] = await Promise.all([
    listDirectory(),
    StaffFaceTemplate.find({ isActive: true })
      .select('entityType entityId consentAt')
      .lean(),
  ]);
  const templateByKey = new Map(
    templates.map((template) => [`${template.entityType}:${template.entityId}`, template])
  );
  const staff = directory
    .filter((person) => ['teacher', 'clerk', 'employee'].includes(person.entityType))
    .map((person) => {
      const template = templateByKey.get(`${person.entityType}:${person.entityId}`);
      return {
        entityType: person.entityType,
        entityId: person.entityId,
        displayName: person.displayName,
        designation: person.designation,
        faceRegistered: Boolean(template),
        consentAt: template?.consentAt || null,
      };
    })
    .sort((left, right) => left.displayName.localeCompare(right.displayName));
  response.json({ staff, encryptionConfigured: isFaceTemplateEncryptionConfigured() });
});

router.post('/face-templates', requireRole('admin', 'clerk'), async (request, response) => {
  if (!isFaceTemplateEncryptionConfigured()) {
    response.status(503).json({
      message: 'Face attendance is not configured. Set FACE_TEMPLATE_ENCRYPTION_KEY on the API server.',
    });
    return;
  }
  if (request.body?.consent !== true) {
    response.status(400).json({ message: 'The staff member must provide consent before face registration.' });
    return;
  }
  if (!Number.isInteger(Number(request.body?.blinkCount)) || Number(request.body.blinkCount) < 3) {
    response.status(400).json({ message: 'Face registration requires at least three eye blinks.' });
    return;
  }
  const descriptor = normalizeFaceDescriptor(request.body?.descriptor);
  if (!descriptor) {
    response.status(400).json({ message: 'A valid face scan is required. Please try again.' });
    return;
  }
  const person = await findDirectoryPerson(request.body);
  if (!person || !['teacher', 'clerk', 'employee'].includes(person.entityType)) {
    response.status(404).json({ message: 'Matching teacher, clerk or employee profile was not found.' });
    return;
  }
  const existing = await StaffFaceTemplate.findOne({
    entityType: person.entityType,
    entityId: person.entityId,
  }).select('_id').lean();
  if (existing) {
    response.status(409).json({
      message: 'This staff member already has a face registration. Revoke it before registering again.',
    });
    return;
  }

  const encrypted = encryptFaceDescriptor(descriptor);
  try {
    await StaffFaceTemplate.create({
      ...person,
      ...encrypted,
      consentAt: new Date(),
      consentVersion: 'staff-face-attendance-v1',
      enrolledBy: request.auth.username,
      isActive: true,
    });
  } catch (error) {
    if (error?.code !== 11000) throw error;
    response.status(409).json({
      message: 'This staff member already has a face registration. Refresh the list and try again.',
    });
    return;
  }

  emitRealtimeInvalidation(eventName, ['admin', 'clerk']);
  response.status(201).json({ message: 'Face registered securely. No photo or video was stored.' });
});

router.delete(
  '/face-templates/:entityType/:entityId',
  requireRole('admin', 'clerk'),
  async (request, response) => {
    const entityType = clean(request.params.entityType).toLowerCase();
    const entityId = upper(request.params.entityId);
    if (!['teacher', 'clerk', 'employee'].includes(entityType) || !entityId) {
      response.status(400).json({ message: 'A valid staff type and ID are required.' });
      return;
    }
    const result = await StaffFaceTemplate.deleteOne({ entityType, entityId });
    if (!result.deletedCount) {
      response.status(404).json({ message: 'No face registration exists for this staff member.' });
      return;
    }
    emitRealtimeInvalidation(eventName, ['admin', 'clerk']);
    response.json({ message: 'Face registration and encrypted template deleted.' });
  }
);

router.post('/staff-challenges', requireRole('admin', 'clerk'), async (request, response) => {
  if (!isFaceTemplateEncryptionConfigured()) {
    response.status(503).json({ message: 'Face attendance is not configured. Contact the administrator.' });
    return;
  }
  const entityType = clean(request.body?.entityType).toLowerCase();
  const entityId = upper(request.body?.entityId);
  const action = clean(request.body?.action).toLowerCase();
  if (!['teacher', 'clerk', 'employee'].includes(entityType) || !entityId) {
    response.status(400).json({ message: 'A valid staff type and ID are required.' });
    return;
  }
  if (!['clock-in', 'clock-out'].includes(action)) {
    response.status(400).json({ message: 'Clock action must be clock-in or clock-out.' });
    return;
  }
  const person = await findDirectoryPerson({ entityType, entityId });
  if (!person) {
    response.status(404).json({ message: 'The selected staff profile was not found.' });
    return;
  }
  const setting = await getSettings();
  const attendanceDate = todayKey(setting.timezone);
  const todayLog = await AttendanceLog.findOne({
    entityType: person.entityType,
    entityId: person.entityId,
    attendanceDate,
  }).lean();
  const legacyStamp = todayLog?.scannedAt;
  const clockedIn = Boolean(todayLog?.clockInAt || (legacyStamp && todayLog.action !== 'clock-out'));
  const clockedOut = Boolean(todayLog?.clockOutAt || (legacyStamp && todayLog.action === 'clock-out'));
  if (action === 'clock-in' && clockedIn) {
    response.status(409).json({ message: 'This staff member has already clocked in today.' });
    return;
  }
  if (action === 'clock-out' && !clockedIn) {
    response.status(409).json({ message: 'This staff member must clock in before clocking out.' });
    return;
  }
  if (action === 'clock-out' && clockedOut) {
    response.status(409).json({ message: 'This staff member has already clocked out today.' });
    return;
  }
  const template = await StaffFaceTemplate.findOne({
    entityType,
    entityId: person.entityId,
    isActive: true,
  }).select('_id').lean();
  if (!template) {
    response.status(409).json({ message: 'Register this staff member’s face before issuing an attendance QR.' });
    return;
  }

  const token = createAttendanceChallengeToken();
  const expiresAt = new Date(Date.now() + 60 * 1000);
  await StaffAttendanceChallenge.updateMany(
    {
      entityType,
      entityId: person.entityId,
      action,
      usedAt: null,
      expiresAt: { $gt: new Date() },
    },
    { $set: { usedAt: new Date() } }
  );
  await StaffAttendanceChallenge.create({
    tokenHash: hashAttendanceChallengeToken(token),
    entityType,
    entityId: person.entityId,
    action,
    issuedBy: request.auth.username,
    expiresAt,
  });
  response.set('Cache-Control', 'no-store');
  response.status(201).json({
    token,
    expiresAt,
    displayName: person.displayName,
    action,
  });
});

router.post('/staff-challenges/revoke', requireRole('admin', 'clerk'), async (request, response) => {
  const tokenHash = hashAttendanceChallengeToken(request.body?.token);
  if (!tokenHash) {
    response.status(400).json({ message: 'A valid attendance QR token is required.' });
    return;
  }
  await StaffAttendanceChallenge.updateOne(
    { tokenHash, usedAt: null },
    { $set: { usedAt: new Date() } }
  );
  response.json({ message: 'Attendance QR revoked.' });
});

router.put('/biometrics', requireRole('admin', 'clerk'), async (request, response) => {
  const person = await findDirectoryPerson(request.body);
  if (!person) {
    response.status(404).json({ message: 'Matching ERP profile was not found for biometric registration.' });
    return;
  }

  const biometricToken = clean(request.body.biometricToken);
  if (biometricToken.length < 4) {
    response.status(400).json({ message: 'Biometric token/device template is required.' });
    return;
  }

  const biometric = await BiometricProfile.findOneAndUpdate(
    { entityType: person.entityType, entityId: person.entityId },
    {
      ...person,
      biometricToken,
      enrolledBy: request.auth.username,
      updatedBy: request.auth.username,
      isActive: request.body.isActive !== false,
    },
    { new: true, upsert: true, setDefaultsOnInsert: true }
  );

  emitRealtimeInvalidation(eventName, ['admin', 'clerk', 'teacher']);
  response.json({ message: 'Biometric profile saved.', biometric });
});

router.post('/scan', requireRole('admin', 'clerk', 'teacher'), validateAttendanceExecution, async (request, response) => {
  const source = clean(request.body.source || request.body.mode || 'qr').toLowerCase();
  const setting = request.attendanceSetting || (await getSettings());

  if (source === 'biometric' && !['admin', 'clerk'].includes(request.auth.role)) {
    response.status(403).json({ message: 'Only admin and clerk can mark biometric attendance.' });
    return;
  }

  if (source === 'qr' && request.auth.role === 'teacher' && !setting.allowTeacherQrScan) {
    response.status(403).json({ message: 'Teacher QR scan is disabled by attendance settings.' });
    return;
  }

  let person = null;
  if (source === 'biometric') {
    const biometric = await BiometricProfile.findOne({
      biometricToken: clean(request.body.biometricToken),
      isActive: true,
    }).lean();
    if (biometric) person = biometric;
  } else {
    person = await findDirectoryPerson(request.body);
  }

  if (!person) {
    response.status(404).json({ message: 'No linked ERP profile found for this scan.' });
    return;
  }

  if (
    request.auth.role === 'teacher' &&
    (person.entityType !== 'student' ||
      !isAssignedClassTeacher(request.auth, person.className))
  ) {
    response.status(403).json({
      message: 'Teachers can only mark students in their assigned class.',
    });
    return;
  }

  const scannedAt = request.serverTimestamp || new Date();
  const requestedStatus = clean(request.body.status).toLowerCase();
  const resolvedStatus = ['manual', 'absent', 'present', 'half-day'].includes(requestedStatus)
    ? requestedStatus
    : resolveStatus(setting, scannedAt);
  if (resolvedStatus === 'closed' && request.body.force !== true) {
    response.status(409).json({
      message: 'Attendance window is closed for this scan.',
      status: resolvedStatus,
      setting,
    });
    return;
  }

  const logPayload = buildLogPayload(
    person,
    {
      ...request.body,
      source,
      recordedBy: request.auth.username,
      geofenceDistanceMeters: request.geofenceDistanceMeters,
      action: request.body.action || 'scan',
    },
    resolvedStatus,
    setting,
    scannedAt
  );

  const log = await AttendanceLog.findOneAndUpdate(
    {
      entityType: logPayload.entityType,
      entityId: logPayload.entityId,
      attendanceDate: logPayload.attendanceDate,
    },
    logPayload,
    { new: true, upsert: true, setDefaultsOnInsert: true }
  );

  emitRealtimeInvalidation(eventName, ['admin', 'clerk', 'teacher']);
  if (request.auth.role === 'teacher') {
    const teacherLog = log.toObject();
    delete teacherLog.fatherName;
    delete teacherLog.motherName;
    delete teacherLog.mobileNumber;
    response.json({ message: 'Attendance marked.', log: teacherLog, setting });
    return;
  }
  response.json({ message: 'Attendance marked.', log, setting });
});

router.post('/clock', requireRole('admin', 'clerk', 'teacher', 'employee'), validateAttendanceExecution, async (request, response) => {
  const source = clean(request.body.source || 'self-service').toLowerCase();
  const action = clean(request.body.action || 'clock-in').toLowerCase();
  const setting = request.attendanceSetting || (await getSettings());

  if (!['clock-in', 'clock-out'].includes(action)) {
    response.status(400).json({ message: 'Clock action must be clock-in or clock-out.' });
    return;
  }
  if (!ATTENDANCE_LOG_SOURCES.includes(source)) {
    response.status(400).json({ message: 'Attendance source is invalid. Refresh the app and try again.' });
    return;
  }

  if (isOffDay(todayKey(setting.timezone), 'teacher', setting)) {
    response.status(409).json({ message: 'Today is a holiday. Attendance is closed.' });
    return;
  }

  const person = await findDirectoryPerson({
    entityType: request.auth.role,
    entityId: request.auth.username,
  });

  if (!person) {
    response.status(404).json({ message: 'No linked staff profile found for this account.' });
    return;
  }

  const attendanceDate = todayKey(setting.timezone);
  const isClockOut = action === 'clock-out';
  const now = request.serverTimestamp || new Date();

  // Read today's existing state to enforce clock-in-once + clock-out ordering.
  const existing = await AttendanceLog.findOne({
    entityType: person.entityType,
    entityId: person.entityId,
    attendanceDate,
  }).lean();
  const hasClockIn = Boolean(existing?.clockInAt);
  const hasClockOut = Boolean(existing?.clockOutAt);

  if (isClockOut) {
    if (!hasClockIn) {
      response.status(409).json({ message: 'Please clock in first.' });
      return;
    }
    if (hasClockOut) {
      response.status(409).json({ message: 'You have already clocked out today.' });
      return;
    }
  } else if (hasClockIn) {
    response.status(409).json({ message: 'You have already clocked in today.', clockedIn: true });
    return;
  }

  // Clock-in decides the day's status (present / half-day by scan time). Clock-out
  // keeps whatever status the clock-in already established.
  let dayStatus;
  if (isClockOut) {
    dayStatus = existing?.status || 'present';
  } else {
    dayStatus = resolveStatus(setting, now);
    if (dayStatus === 'closed') dayStatus = 'half-day';
  }

  const clockFields = isClockOut
    ? { clockInAt: existing?.clockInAt || null, clockOutAt: now }
    : { clockInAt: now, clockOutAt: existing?.clockOutAt || null };

  const logPayload = buildLogPayload(
    person,
    {
      ...request.body,
      source,
      action: isClockOut ? 'clock-out' : 'clock-in',
      attendanceDate,
      status: dayStatus,
      recordedBy: request.auth.username,
      geofenceDistanceMeters: request.geofenceDistanceMeters,
      ...clockFields,
    },
    dayStatus,
    setting,
    now
  );

  const logFilter = {
    entityType: logPayload.entityType,
    entityId: logPayload.entityId,
    attendanceDate: logPayload.attendanceDate,
    ...(isClockOut
      ? { clockInAt: { $ne: null }, clockOutAt: null }
      : { clockInAt: null }),
  };
  let log;
  try {
    log = await AttendanceLog.findOneAndUpdate(logFilter, logPayload, {
      new: true,
      upsert: !isClockOut,
      setDefaultsOnInsert: true,
    });
  } catch (error) {
    if (error?.code !== 11000) throw error;
    const current = await AttendanceLog.findOne({
      entityType: logPayload.entityType,
      entityId: logPayload.entityId,
      attendanceDate: logPayload.attendanceDate,
    }).lean();
    const alreadyRecorded = isClockOut ? Boolean(current?.clockOutAt) : Boolean(current?.clockInAt);
    if (!alreadyRecorded) throw error;
    response.status(409).json({
      message: isClockOut ? 'You have already clocked out today.' : 'You have already clocked in today.',
    });
    return;
  }
  if (!log) {
    response.status(409).json({
      message: isClockOut ? 'You have already clocked out today.' : 'You have already clocked in today.',
    });
    return;
  }

  emitRealtimeInvalidation(eventName, ['admin', 'clerk', 'teacher', 'employee']);
  response.json({ message: `${isClockOut ? 'Clock-out' : 'Clock-in'} recorded.`, log, setting });
});

// Today's clock state for the signed-in staff member so the client can render
// exactly one action (Clock In → Clock Out → done).
router.get('/my-clock-status', requireRole('admin', 'clerk', 'teacher', 'employee'), async (request, response) => {
  const setting = await getSettings();
  const attendanceDate = todayKey(setting.timezone);
  const person = await findDirectoryPerson({
    entityType: request.auth.role,
    entityId: request.auth.username,
  });
  const entityType = person?.entityType || request.auth.role;
  const entityId = person?.entityId || upper(request.auth.username);

  // A holiday / off day means there is nothing to clock — surface it so the
  // client can hide the clock-in action and skip counting the day.
  if (isOffDay(attendanceDate, 'teacher', setting)) {
    response.json({
      clockedIn: false,
      clockedOut: false,
      clockInAt: null,
      clockOutAt: null,
      status: 'off',
      isOffDay: true,
      timezone: setting.timezone || DEFAULT_ATTENDANCE_TIMEZONE,
    });
    return;
  }

  const log = await AttendanceLog.findOne({ entityType, entityId, attendanceDate }).lean();

  // Prefer the explicit clockInAt/clockOutAt fields; fall back to scannedAt+action
  // for any legacy row written before those fields existed.
  const toIso = (value) => (value ? new Date(value).toISOString() : null);
  const legacyStamp = log?.scannedAt ? new Date(log.scannedAt).toISOString() : null;
  const clockInAt =
    toIso(log?.clockInAt) || (log && log.action !== 'clock-out' ? legacyStamp : null);
  const clockOutAt =
    toIso(log?.clockOutAt) || (log && log.action === 'clock-out' ? legacyStamp : null);

  response.json({
    clockedIn: Boolean(clockInAt),
    clockedOut: Boolean(clockOutAt),
    clockInAt,
    clockOutAt,
    status: log?.status || 'absent',
    timezone: setting.timezone || DEFAULT_ATTENDANCE_TIMEZONE,
  });
});

router.get('/my-summary', requireRole('teacher'), async (request, response) => {
  const setting = await getSettings();
  const today = todayKey(setting.timezone);
  const person = await findDirectoryPerson({
    entityType: 'teacher',
    entityId: request.auth.username,
  });
  if (!person) {
    response.status(404).json({ message: 'No linked teacher profile found for this account.' });
    return;
  }

  const monthStart = `${today.slice(0, 7)}-01`;
  const joinedOn = normalizeDateKey(person.joinDate);
  const startDate = joinedOn && joinedOn > monthStart ? joinedOn : monthStart;
  const logs = await AttendanceLog.find({
    entityType: 'teacher',
    entityId: person.entityId,
    attendanceDate: { $gte: startDate, $lte: today },
  })
    .select('attendanceDate status')
    .lean();
  const summary = buildStaffAttendanceSummary({
    logs,
    monthStart: startDate,
    today,
    isOffDay: (date) => isOffDay(date, 'teacher', setting),
  });

  response.json({
    ...summary,
    displayName: person.displayName,
    timezone: setting.timezone || DEFAULT_ATTENDANCE_TIMEZONE,
  });
});

router.post('/override-tokens', requireRole('admin'), async (request, response) => {
  const teacherUsername = upper(request.body.teacherUsername);
  const requestedClassName = clean(request.body.className);
  const attendanceDate = clean(request.body.attendanceDate);
  const setting = await getSettings();
  const today = todayKey(setting.timezone);

  if (!teacherUsername || !requestedClassName || !isValidDateKey(attendanceDate)) {
    response.status(400).json({
      message: 'Teacher, class, and a valid attendance date are required.',
    });
    return;
  }
  if (attendanceDate >= today) {
    response.status(400).json({ message: 'Override tokens are only for past attendance dates.' });
    return;
  }

  const teacher = await User.findOne({
    username: teacherUsername,
    role: 'teacher',
    isActive: true,
  })
    .select('username profile')
    .lean();
  const teacherClassName = getClassTeacherClassName(teacher?.profile || {});
  if (
    !teacher ||
    teacher.profile?.teacherProfile?.isClassTeacher !== 'Yes' ||
    !teacherClassName ||
    normalizeClassName(teacherClassName) !== normalizeClassName(requestedClassName)
  ) {
    response.status(400).json({
      message: 'Selected teacher is not the active class teacher for this class.',
    });
    return;
  }

  const { token, tokenHash } = createAttendanceOverrideToken();
  const expiresAt = new Date(Date.now() + ATTENDANCE_OVERRIDE_TTL_MS);
  const classKey = normalizeClassName(teacherClassName);

  await AttendanceOverrideToken.updateMany(
    {
      teacherUsername,
      classKey,
      attendanceDate,
      usedAt: null,
      revokedAt: null,
    },
    { $set: { revokedAt: new Date() } }
  );
  await AttendanceOverrideToken.create({
    tokenHash,
    teacherUsername,
    classKey,
    attendanceDate,
    issuedBy: request.auth.username,
    expiresAt,
  });

  response.status(201).json({
    token,
    expiresAt: expiresAt.toISOString(),
    message: 'One-time attendance override token issued.',
  });
});

router.post('/students/batch', requireRole('admin', 'clerk', 'teacher'), async (request, response) => {
  const setting = await getSettings();
  const attendanceDate = clean(request.body.attendanceDate) || todayKey(setting.timezone);
  let className = clean(request.body.className);
  const overrideToken = clean(request.body.adminOverrideToken);
  const today = todayKey(setting.timezone);
  const isHistorical = attendanceDate < today;
  const isTeacher = request.auth.role === 'teacher';

  if (!className || !Array.isArray(request.body.records) || !request.body.records.length) {
    response.status(400).json({ message: 'Class and attendance records are required.' });
    return;
  }
  if (!isValidDateKey(attendanceDate) || attendanceDate > today) {
    response.status(400).json({ message: 'Attendance date must be a valid date no later than today.' });
    return;
  }

  if (isTeacher) {
    const assignedClass = getClassTeacherClassName(request.auth);
    if (
      !isAssignedClassTeacher(request.auth, className)
    ) {
      response.status(403).json({ message: 'Only the assigned class teacher can update this class register.' });
      return;
    }
    className = assignedClass;
    if (isHistorical && !overrideToken) {
      response.status(403).json({ message: 'A valid Admin-issued override token is required for past attendance.' });
      return;
    }
  }

  if (isOffDay(attendanceDate, 'student', setting)) {
    response.status(409).json({
      message: 'This day is a declared holiday / off day. Student attendance is closed for this date.',
    });
    return;
  }

  const directory = await listDirectory();
  const studentsById = new Map(
    directory
      .filter(
        (item) =>
          item.entityType === 'student' &&
          normalizeClassName(item.className) === normalizeClassName(className)
      )
      .map((item) => [item.entityId, item])
  );
  const scannedAt = new Date();
  const writes = [];
  const notifyTargets = [];
  const seenEntityIds = new Set();

  for (const record of request.body.records) {
    const entityId = upper(record.entityId || record.admissionNumber);
    if (!entityId) {
      response.status(400).json({
        message: 'Attendance records must include a student identifier. No records were saved.',
      });
      return;
    }
    if (seenEntityIds.has(entityId)) continue;
    seenEntityIds.add(entityId);
    const person = studentsById.get(entityId);
    const status = clean(record.status).toLowerCase();
    if (!person || !['absent', 'present'].includes(status)) {
      response.status(400).json({
        message: 'Attendance records contain an unknown student or invalid status. No records were saved.',
      });
      return;
    }

    notifyTargets.push({ admissionNumber: person.admissionNumber, status });
    const logPayload = buildLogPayload(
      person,
      {
        source: 'manual',
        action: request.auth.role === 'admin' ? 'override' : 'student-register',
        attendanceDate,
        recordedBy: request.auth.username,
        note: clean(request.body.note) || (request.auth.role === 'admin' ? 'Admin override register update' : 'Class register update'),
      },
      status,
      setting,
      scannedAt
    );

    writes.push({
      updateOne: {
        filter: { entityType: 'student', entityId: person.entityId, attendanceDate },
        update: { $set: logPayload },
        upsert: true,
      },
    });
  }

  if (!writes.length) {
    response.status(400).json({ message: 'No valid student attendance records were provided.' });
    return;
  }

  let overrideApproval = null;
  if (isTeacher && isHistorical) {
    const consumed = await AttendanceOverrideToken.findOneAndUpdate(
      buildAttendanceOverrideTokenFilter({
        token: overrideToken,
        teacherUsername: request.auth.username,
        className,
        attendanceDate,
      }),
      { $set: { usedAt: new Date(), usedBy: upper(request.auth.username) } },
      { new: true }
    ).lean();
    if (!consumed) {
      response.status(403).json({
        message: 'Override token is invalid, expired, already used, or not valid for this teacher, class, and date.',
      });
      return;
    }
    overrideApproval = consumed;
  }

  if (overrideApproval) {
    writes.forEach((write) => {
      const payload = write.updateOne.update.$set;
      payload.note = `Admin-approved historical attendance edit (${overrideApproval.issuedBy}).`;
      payload.audit = {
        ...payload.audit,
        overrideTokenId: String(overrideApproval._id),
        overrideIssuedBy: overrideApproval.issuedBy,
      };
    });
  }

  await AttendanceLog.bulkWrite(writes);

  for (const target of notifyTargets) {
    createNotification({
      title: 'Attendance Marked',
      description: `You were marked ${target.status} on ${attendanceDate} for ${className}.`,
      type: 'attendance',
      linkPage: 'Attendance',
      recipientRole: 'student',
      recipientStudentId: target.admissionNumber,
    }).catch(() => {});
  }

  let savedLogsQuery = AttendanceLog.find({
    attendanceDate,
    className: classNameRegex(className),
    entityType: 'student',
  });
  if (isTeacher) {
    savedLogsQuery = savedLogsQuery.select('-fatherName -motherName -mobileNumber');
  }
  const logs = await savedLogsQuery.lean();
  emitRealtimeInvalidation(eventName, ['admin', 'clerk', 'teacher']);
  response.json({ message: `Saved ${writes.length} attendance records.`, count: writes.length, logs });
});

router.get('/logs', requireRole('admin', 'clerk', 'teacher', 'student'), async (request, response) => {
  const period = clean(request.query.period || 'monthly').toLowerCase();
  const attendanceDate = clean(request.query.date);
  const from = clean(request.query.from) || (attendanceDate ? '' : getPeriodRange(period));
  const query = {};

  if (attendanceDate) query.attendanceDate = attendanceDate;
  if (from) query.attendanceDate = { $gte: from };
  if (request.query.className) query.className = clean(request.query.className);
  if (request.query.entityType) query.entityType = clean(request.query.entityType).toLowerCase();
  if (request.query.entityId) query.entityId = upper(request.query.entityId);

  if (request.auth.role === 'teacher') {
    const assignedClass = getClassTeacherClassName(request.auth);
    if (!assignedClass) {
      response.status(403).json({ message: 'Attendance history is limited to class teachers.' });
      return;
    }
    if (
      (request.query.className &&
        !isAssignedClassTeacher(request.auth, request.query.className)) ||
      (request.query.entityType &&
        clean(request.query.entityType).toLowerCase() !== 'student')
    ) {
      response.status(403).json({ message: 'You can only view student attendance for your assigned class.' });
      return;
    }
    query.entityType = 'student';
    query.className = classNameRegex(assignedClass);
  }

  if (request.auth.role === 'student') {
    const user = await User.findOne({ username: request.auth.username }).lean();
    const profileIds = (user?.profile?.studentProfiles || [])
      .map((student) => upper(student.admissionNumber || student.id))
      .filter(Boolean);
    query.entityType = 'student';
    query.entityId = { $in: profileIds.length ? profileIds : [upper(request.auth.username.replace(/^STD-/, ''))] };
  }

  let logQuery = AttendanceLog.find(query)
    .sort({ attendanceDate: -1, scannedAt: -1 })
    .limit(1200);
  if (request.auth.role === 'teacher') {
    logQuery = logQuery.select('-fatherName -motherName -mobileNumber');
  }
  const logs = await logQuery.lean();
  response.json({ logs });
});

const toLocalKey = (date) => dateKeyInTimezone(date);
const monthBounds = (reference = new Date()) => {
  const [year, month] = dateKeyInTimezone(reference).split('-').map(Number);
  const first = new Date(Date.UTC(year, month - 1, 1));
  const last = new Date(Date.UTC(year, month, 0));
  return { from: toLocalKey(first), to: toLocalKey(last) };
};

router.get('/staff-records', requireRole('admin', 'clerk'), async (request, response) => {
  const defaults = monthBounds();
  const from = clean(request.query.from) || defaults.from;
  const to = clean(request.query.to) || defaults.to;

  const [directory, logs] = await Promise.all([
    listDirectory(),
    AttendanceLog.find({
      entityType: { $in: ['teacher', 'clerk', 'employee'] },
      attendanceDate: { $gte: from, $lte: to },
    })
      .sort({ attendanceDate: 1, scannedAt: 1 })
      .lean(),
  ]);

  // Seed with every staff member from the directory so admins can see who
  // never clocked in (daysPresent 0, empty days list).
  const staffById = new Map();
  directory
    .filter((person) => ['teacher', 'clerk', 'employee'].includes(person.entityType))
    .forEach((person) => {
      staffById.set(person.entityId, {
        entityId: person.entityId,
        displayName: person.displayName || person.entityId,
        role: person.entityType,
        designation: person.designation || person.entityType,
        _days: new Map(),
      });
    });

  // Merge logs per (entityId, date). Only ONE AttendanceLog row can exist per
  // staff/day (unique index), but its `action` tells us whether the recorded
  // scannedAt is a clock-in or clock-out; clock-out logs still imply presence.
  logs.forEach((log) => {
    let staff = staffById.get(log.entityId);
    if (!staff) {
      staff = {
        entityId: log.entityId,
        displayName: log.displayName || log.entityId,
        role: log.entityType,
        designation: log.entityType,
        _days: new Map(),
      };
      staffById.set(log.entityId, staff);
    }
    const date = log.attendanceDate;
    const day = staff._days.get(date) || { date, clockInAt: null, clockOutAt: null, status: log.status };
    const stamp = log.scannedAt ? new Date(log.scannedAt).toISOString() : null;
    const clockInAt = log.clockInAt
      ? new Date(log.clockInAt).toISOString()
      : log.action !== 'clock-out'
        ? stamp
        : null;
    const clockOutAt = log.clockOutAt
      ? new Date(log.clockOutAt).toISOString()
      : log.action === 'clock-out'
        ? stamp
        : null;
    day.clockInAt = clockInAt || day.clockInAt;
    day.clockOutAt = clockOutAt || day.clockOutAt;
    // Prefer a present-ish status label if any log for the day was present.
    if (log.status === 'present' || log.status === 'manual') day.status = log.status;
    else if (!day.status) day.status = log.status;
    staff._days.set(date, day);
  });

  const isPresentDay = (day) =>
    Boolean(day.clockInAt || day.clockOutAt) &&
    day.status !== 'absent';

  const staff = Array.from(staffById.values())
    .map((entry) => {
      const days = Array.from(entry._days.values()).sort((a, b) => a.date.localeCompare(b.date));
      const daysPresent = days.filter(isPresentDay).length;
      return {
        entityId: entry.entityId,
        displayName: entry.displayName,
        role: entry.role,
        daysPresent,
        days,
      };
    })
    .sort((a, b) => a.displayName.localeCompare(b.displayName));

  response.json({ from, to, staff });
});

const MONTH_NAMES = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];
const pad2 = (value) => String(value).padStart(2, '0');
const normalizeDateKey = (value) => {
  const raw = clean(value);
  if (!raw) return '';
  if (/^\d{4}-\d{2}-\d{2}/.test(raw)) return raw.slice(0, 10);
  const parsed = new Date(raw);
  return Number.isNaN(parsed.getTime()) ? '' : toLocalKey(parsed);
};

// Per-staff monthly attendance breakdown that powers the Staff Attendance
// screen (monthly cards + datewise detail + client-side export).
router.get('/staff-report', requireRole('admin', 'clerk'), async (request, response) => {
  const entityId = upper(request.query.entityId);
  if (!entityId) {
    response.status(400).json({ message: 'entityId is required.' });
    return;
  }

  const fromInput = normalizeDateKey(request.query.from);
  const toInput = normalizeDateKey(request.query.to);

  const [directory, logs, setting] = await Promise.all([
    listDirectory(),
    AttendanceLog.find({
      entityType: { $in: ['teacher', 'clerk', 'employee', 'admin'] },
      entityId,
      ...(fromInput || toInput
        ? {
            attendanceDate: {
              ...(fromInput ? { $gte: fromInput } : {}),
              ...(toInput ? { $lte: toInput } : {}),
            },
          }
        : {}),
    })
      .sort({ attendanceDate: 1, scannedAt: 1 })
      .lean(),
    getSettings(),
  ]);

  const person = directory.find(
    (item) =>
      ['teacher', 'clerk', 'employee', 'admin'].includes(item.entityType) && item.entityId === entityId
  );

  // One AttendanceLog row per staff/day; index it by date for O(1) day lookups.
  const logByDate = new Map();
  logs.forEach((log) => {
    const stamp = log.scannedAt ? new Date(log.scannedAt).toISOString() : null;
    const clockInAt = log.clockInAt
      ? new Date(log.clockInAt).toISOString()
      : log.action !== 'clock-out'
      ? stamp
      : null;
    const clockOutAt = log.clockOutAt
      ? new Date(log.clockOutAt).toISOString()
      : log.action === 'clock-out'
      ? stamp
      : null;
    logByDate.set(log.attendanceDate, { status: log.status, clockInAt, clockOutAt });
  });

  const today = todayKey(setting.timezone);
  const earliestLog = logs.length ? logs[0].attendanceDate : '';
  const joinDate = normalizeDateKey(person?.joinDate) || earliestLog || today;

  // Effective span: explicit from/to when given, else joinDate → today.
  let start = fromInput || joinDate;
  let end = toInput || today;
  if (start > end) start = end;

  const months = [];
  let year = Number(start.slice(0, 4));
  let month = Number(start.slice(5, 7));
  const endYear = Number(end.slice(0, 4));
  const endMonth = Number(end.slice(5, 7));
  let guard = 0;

  while ((year < endYear || (year === endYear && month <= endMonth)) && guard < 240) {
    const monthKey = `${year}-${pad2(month)}`;
    const lastDayNum = new Date(year, month, 0).getDate();
    const monthStartKey = `${monthKey}-01`;
    const monthEndKey = `${monthKey}-${pad2(lastDayNum)}`;
    const dayFromKey = start > monthStartKey ? start : monthStartKey;
    const dayToKey = end < monthEndKey ? end : monthEndKey;
    const dayFrom = Number(dayFromKey.slice(8, 10));
    const dayTo = Number(dayToKey.slice(8, 10));

    const days = [];
    for (let dayNum = dayFrom; dayNum <= dayTo; dayNum += 1) {
      const dateKey = `${monthKey}-${pad2(dayNum)}`;
      const entry = logByDate.get(dateKey);
      const weekday = new Date(`${dateKey}T00:00:00.000Z`).toLocaleDateString('en-US', {
        weekday: 'short',
        timeZone: 'UTC',
      });

      let status;
      if (isOffDay(dateKey, 'teacher', setting)) {
        // Declared / recurring holiday or outside the session — neither present
        // nor absent; excluded from every count below.
        status = 'off';
      } else if (entry?.status) {
        status = entry.status;
      } else if (dateKey < today) {
        // Working day, in the past, no clock log at all → auto-absent.
        status = 'absent';
      } else {
        // Today (not yet clocked) or a future day stays pending.
        status = 'unmarked';
      }

      days.push({
        date: dateKey,
        weekday,
        status,
        clockInAt: entry?.clockInAt || null,
        clockOutAt: entry?.clockOutAt || null,
      });
    }

    const schoolDays = days.filter(
      (day) => day.status !== 'unmarked' && day.status !== 'off'
    ).length;
    const presentDays = days.filter(
      (day) => day.status === 'present' || day.status === 'manual'
    ).length;
    const halfDays = days.filter((day) => day.status === 'half-day').length;
    const absentDays = days.filter((day) => day.status === 'absent').length;
    const percent = schoolDays
      ? Number((((presentDays + halfDays * 0.5) / schoolDays) * 100).toFixed(1))
      : 0;

    months.push({
      month: monthKey,
      label: `${MONTH_NAMES[month - 1]} ${year}`,
      schoolDays,
      presentDays,
      absentDays,
      halfDays,
      percent,
      days,
    });

    month += 1;
    if (month > 12) {
      month = 1;
      year += 1;
    }
    guard += 1;
  }

  response.json({
    entityId,
    displayName: person?.displayName || logs[0]?.displayName || entityId,
    role: person?.entityType || logs[0]?.entityType || 'teacher',
    designation: person?.designation || person?.entityType || logs[0]?.entityType || 'teacher',
    joinDate,
    timezone: setting.timezone || DEFAULT_ATTENDANCE_TIMEZONE,
    months,
  });
});

router.get('/overview', requireRole('admin', 'clerk', 'teacher'), async (request, response) => {
  const settings = await getSettings();
  const date = clean(request.query.date) || todayKey(settings.timezone);
  let className = clean(request.query.className);
  const period = clean(request.query.period || 'monthly').toLowerCase();
  const isTeacher = request.auth.role === 'teacher';
  if (isTeacher) {
    const assignedClass = getClassTeacherClassName(request.auth);
    if (!assignedClass) {
      response.status(403).json({ message: 'Student attendance is limited to class teachers.' });
      return;
    }
    if (className && !isAssignedClassTeacher(request.auth, className)) {
      response.status(403).json({ message: 'You are not allotted to this class.' });
      return;
    }
    className = assignedClass;
  }

  const attendanceQuery = {
    attendanceDate: date,
    ...(className ? { className: classNameRegex(className) } : {}),
    ...(isTeacher ? { entityType: 'student' } : {}),
  };
  const trendMatch = {
    attendanceDate: { $gte: getPeriodRange(period, settings.timezone) },
    ...(isTeacher
      ? { className: classNameRegex(className), entityType: 'student' }
      : {}),
  };
  const [directory, logs, trend] = await Promise.all([
    listDirectory(),
    AttendanceLog.find(attendanceQuery)
      .select(isTeacher ? '-fatherName -motherName -mobileNumber' : '')
      .lean(),
    AttendanceLog.aggregate([
      { $match: trendMatch },
      {
        $group: {
          _id: '$attendanceDate',
          present: { $sum: { $cond: [{ $eq: ['$status', 'present'] }, 1, 0] } },
          halfDay: { $sum: { $cond: [{ $eq: ['$status', 'half-day'] }, 1, 0] } },
          absent: { $sum: { $cond: [{ $eq: ['$status', 'absent'] }, 1, 0] } },
          manual: { $sum: { $cond: [{ $eq: ['$status', 'manual'] }, 1, 0] } },
        },
      },
      { $project: { _id: 0, date: '$_id', present: 1, halfDay: 1, absent: 1, manual: 1 } },
      { $sort: { date: 1 } },
    ]),
  ]);

  const logByKey = new Map(logs.map((log) => [`${log.entityType}:${log.entityId}`, log]));
  const isPastDate = date < todayKey(settings.timezone);
  const buildCountsForType = (entityType) => {
    const group = entityType === 'student' ? 'student' : 'teacher';
    const people = directory.filter((item) => item.entityType === entityType);
    // Whole group is off on this date — count nobody present or absent.
    if (isOffDay(date, group, settings)) {
      return { total: 0, present: 0, absent: 0, late: 0, pending: 0, off: true };
    }
    const isStaff = group === 'teacher';
    return people.reduce(
      (acc, item) => {
        const status = logByKey.get(`${item.entityType}:${item.entityId}`)?.status || '';
        if (status === 'present' || status === 'manual') acc.present += 1;
        else if (status === 'half-day') acc.late += 1;
        else if (!status && isStaff && !isPastDate) {
          // Today (or future) staff who have not clocked yet are pending, not absent.
          acc.pending += 1;
        } else acc.absent += 1;
        acc.total += 1;
        return acc;
      },
      { total: 0, present: 0, absent: 0, late: 0, pending: 0 }
    );
  };
  const roster = directory
    .filter((item) => item.entityType === 'student')
    .filter(
      (item) =>
        !className || normalizeClassName(item.className) === normalizeClassName(className)
    )
    .map((item) => ({
      ...(isTeacher ? minimalTeacherRosterEntry(item) : item),
      todayLog: logByKey.get(`${item.entityType}:${item.entityId}`) || null,
    }));
  const counts = roster.reduce(
    (acc, item) => {
      const status = item.todayLog?.status || 'unmarked';
      acc[status] = (acc[status] || 0) + 1;
      acc.total += 1;
      return acc;
    },
    { total: 0, present: 0, 'half-day': 0, absent: 0, manual: 0, closed: 0, unmarked: 0 }
  );
  response.json({
    date,
    settings,
    isStudentOffDay: isOffDay(date, 'student', settings),
    isTeacherOffDay: isOffDay(date, 'teacher', settings),
    counts,
    ...(isTeacher
      ? {}
      : {
          roleSummary: {
            clerk: buildCountsForType('clerk'),
            teacher: buildCountsForType('teacher'),
            student: buildCountsForType('student'),
          },
        }),
    roster,
    logs,
    trend,
  });
});

export default router;
