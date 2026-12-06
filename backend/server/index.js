import cors from 'cors';
import compression from 'compression';
import express from 'express';
import { createServer } from 'node:http';
import { Server } from 'socket.io';
import './utils/loadEnv.js';
import academicCalendarRoutes from './routes/academicCalendar.js';
import adminResetRoutes from './routes/adminReset.js';
import aiRoutes from './routes/ai.js';
import assistantRoutes from './routes/assistant.js';
import classInfoRoutes from './routes/classInfo.js';
import applicationRoutes from './routes/applications.js';
import assignmentRoutes from './routes/assignments.js';
import attendanceRoutes, { staffAttendancePublicRoutes } from './routes/attendance.js';
import authRoutes from './routes/auth.js';
import dashboardRoutes from './routes/dashboard.js';
import desktopSessionRoutes from './routes/desktopSessions.js';
import examinationRoutes from './routes/examinations.js';
import examPortalRoutes from './routes/examPortal.js';
import scholarshipExamRoutes from './routes/scholarshipExams.js';
import eventRoutes from './routes/events.js';
import feesRoutes from './routes/fees.js';
import gmailRoutes from './routes/gmail.js';
import whatsappIntegrationRoutes from './routes/whatsappIntegration.js';
import whatsappRoutes from './routes/whatsapp.js';
import inventoryRoutes from './routes/inventory.js';
import webResultsRoutes, { publicWebResultsRouter } from './routes/webResults.js';
import leaveRequestRoutes from './routes/leaveRequests.js';
import maintenanceModeRoutes from './routes/maintenanceMode.js';
import meetingRoutes from './routes/meetings.js';
import moduleStateRoutes from './routes/moduleState.js';
import mediaRoutes from './routes/media.js';
import noticeRoutes from './routes/notices.js';
import notificationRoutes from './routes/notifications.js';
import payrollRoutes from './routes/payroll.js';
import searchRoutes from './routes/search.js';
import studentDocumentRoutes from './routes/studentDocuments.js';
import teacherDocumentRoutes from './routes/teacherDocuments.js';
import timetableRoutes from './routes/timetable.js';
import vaultRoutes from './routes/vault.js';
import { closePostgres, connectPostgres, getDbStatus, isMongoConnected } from './db.js';
import { scheduleEventCleanup } from './utils/eventCleanup.js';
import { requireAuth } from './middleware/auth.js';
import { maintenanceModeGuard } from './middleware/maintenanceMode.js';
import { verifyAuthToken, verifyScholarshipStudentToken } from './utils/authToken.js';
import User from './models/User.js';
import ScholarshipStudent from './models/ScholarshipStudent.js';
import { needsPasswordChange } from './utils/passwordPolicy.js';
import { createCorsOriginPolicy } from './utils/corsPolicy.js';
import {
  realtimeMutationMiddleware,
  realtimeScholarshipFamilyRoom,
  realtimeRoleRoom,
  setRealtimeServer,
  trackRealtimeSocket,
} from './realtime.js';
import {
  createSessionMiddleware,
  isScholarshipStudentSessionPath,
  SCHOLARSHIP_SESSION_COOKIE,
} from './utils/session.js';
import { startBrevoOutboxWorker } from './utils/mailer.js';

const app = express();
const server = createServer(app);
const port = process.env.PORT || 5000;

const { isAllowedOrigin } = createCorsOriginPolicy(process.env);

const corsOrigin = (origin, callback) => {
  if (isAllowedOrigin(origin)) {
    callback(null, true);
    return;
  }

  const error = new Error(`CORS Blocked for Origin: ${origin}`);
  error.statusCode = 403;
  callback(error);
};

const sessionMiddleware = createSessionMiddleware();
const scholarshipStudentSessionMiddleware = createSessionMiddleware(SCHOLARSHIP_SESSION_COOKIE);
const corsMiddleware = cors({
  origin: corsOrigin,
  credentials: true,
  methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
  allowedHeaders: [
    'Content-Type',
    'Authorization',
    'X-Device-Id',
    'x-device-id',
    'X-MGPS-Desktop',
    'x-mgps-desktop',
  ],
  optionsSuccessStatus: 204,
});

app.set('trust proxy', 1);
// gzip every response — the ModuleState blobs (with base64 photos/docs) compress
// ~5-10x, which is the single biggest win for slow mobile loads.
app.use(compression());
app.use(corsMiddleware);
app.options(/.*/, corsMiddleware);
app.use((request, response, next) => {
  const middleware = isScholarshipStudentSessionPath(request.path)
    ? scholarshipStudentSessionMiddleware
    : sessionMiddleware;
  middleware(request, response, next);
});
// 25mb so base64 document/photo payloads inside master-data blobs (e.g. the
// student roster with attached documents) aren't rejected as "payload too large"
// on save. Note: a single Mongo document still caps at 16MB — large binary
// documents should ideally live in their own collection.
app.use(express.json({ limit: '25mb' }));
app.use('/api', realtimeMutationMiddleware);

const io = new Server(server, {
  cors: {
    origin: corsOrigin,
    credentials: true,
  },
});

io.engine.use(sessionMiddleware);
setRealtimeServer(io);

io.use(async (socket, next) => {
  // Web clients authenticate via the cookie session; mobile clients (no cookie
  // jar) pass a Bearer token in the socket handshake auth payload.
  const sessionAuth = socket.request.session?.auth;
  const handshake = socket.handshake || {};
  const rawToken =
    handshake.auth?.token ||
    (typeof handshake.headers?.authorization === 'string' && handshake.headers.authorization.startsWith('Bearer ')
      ? handshake.headers.authorization.slice(7)
      : '') ||
    handshake.query?.token ||
    '';

  const tokenAuth = rawToken ? verifyAuthToken(String(rawToken)) : null;
  const auth = rawToken
    ? tokenAuth
    : sessionAuth?.username && sessionAuth?.role
      ? sessionAuth
      : null;
  const scholarshipAuth = rawToken
    ? verifyScholarshipStudentToken(String(rawToken))
    : null;
  if (!isMongoConnected()) {
    next(new Error('Authentication is required.'));
    return;
  }

  if (scholarshipAuth?.familyId && scholarshipAuth.enrollmentNumber) {
    try {
      const student = await ScholarshipStudent.findOne({
        familyId: scholarshipAuth.familyId,
        enrollmentNumber: scholarshipAuth.enrollmentNumber,
        isActive: true,
      })
        .select('_id passwordVersion')
        .lean();
      if (!student || (student.passwordVersion ?? 0) !== scholarshipAuth.passwordVersion) {
        next(new Error('Authentication is required.'));
        return;
      }

      socket.data.auth = {
        username: `scholarship:${scholarshipAuth.familyId}:${scholarshipAuth.enrollmentNumber}`,
        role: 'scholarship-student',
        familyId: scholarshipAuth.familyId,
      };
      next();
      return;
    } catch (error) {
      console.error('[realtime:scholarship-auth]', {
        name: error?.name,
        code: error?.code,
      });
      next(new Error('Authentication is required.'));
      return;
    }
  }

  if (!auth?.username || !auth?.role) {
    next(new Error('Authentication is required.'));
    return;
  }

  try {
    const user = await User.findOne({ username: auth.username })
      .select('username role isActive profile')
      .lean();
    if (!user || !user.isActive || user.role !== auth.role) {
      next(new Error('Authentication is required.'));
      return;
    }
    if (needsPasswordChange(user.profile)) {
      next(new Error('Change your password before using the ERP portal.'));
      return;
    }

    socket.data.auth = { username: user.username, role: user.role };
    next();
  } catch {
    next(new Error('Authentication is required.'));
  }
});

io.on('connection', (socket) => {
  trackRealtimeSocket(socket);
  socket.join(realtimeRoleRoom(socket.data.auth.role));
  if (socket.data.auth.role === 'scholarship-student') {
    socket.join(realtimeScholarshipFamilyRoom(socket.data.auth.familyId));
  }
});

app.get('/api/health', (_request, response) => {
  response.json({
    ok: true,
    database: getDbStatus(),
  });
});

app.use('/api/auth', authRoutes);
app.use('/api/public/web-results', publicWebResultsRouter);
// Media URLs are consumed by <img src> / <Image uri>, which cannot send a
// Bearer header — they authenticate with a per-asset signed token instead, so
// they must be mounted ahead of the global guard.
app.use('/api/media', mediaRoutes);
app.use('/api/public/staff-attendance', staffAttendancePublicRoutes);
app.use('/api/scholarship-exams', scholarshipExamRoutes);
app.use('/api', requireAuth);
app.use('/api', maintenanceModeGuard);
app.use('/api', (request, response, next) => {
  if (request.auth?.role !== 'employee') {
    next();
    return;
  }

  const pathname = request.path.replace(/\/+$/, '') || '/';
  const isRead = request.method === 'GET';
  const isAllowed =
    (isRead && [
      '/academic-calendar/latest',
      '/attendance/my-clock-status',
      '/attendance/settings',
      '/module-state/admin-notices-list',
      '/notifications',
      '/notices',
      '/payroll/me',
    ].includes(pathname)) ||
    (request.method === 'POST' && [
      '/attendance/clock',
      '/notifications/register-token',
      '/notifications/unregister-token',
    ].includes(pathname)) ||
    (request.method === 'PATCH' && pathname === '/notifications/read');

  if (!isAllowed) {
    response.status(403).json({ message: 'This module is not available to employee accounts.' });
    return;
  }

  next();
});
app.use('/api/academic-calendar', academicCalendarRoutes);
app.use('/api/ai/assistant', assistantRoutes);
app.use('/api/ai', aiRoutes);
app.use('/api/class-info', classInfoRoutes);
app.use('/api/applications', applicationRoutes);
app.use('/api/assignments', assignmentRoutes);
app.use('/api/attendance', attendanceRoutes);
app.use('/api/dashboard', dashboardRoutes);
app.use('/api/desktop-sessions', desktopSessionRoutes);
app.use('/api/examinations', examinationRoutes);
app.use('/api/exam-portal', examPortalRoutes);
app.use('/api/events', eventRoutes);
app.use('/api/fees', feesRoutes);
app.use('/api/gmail', gmailRoutes);
app.use('/api/whatsapp-integration', whatsappIntegrationRoutes);
app.use('/api/whatsapp', whatsappRoutes);
app.use('/api/inventory', inventoryRoutes);
app.use('/api/leave-requests', leaveRequestRoutes);
app.use('/api/maintenance-mode', maintenanceModeRoutes);
app.use('/api/meetings', meetingRoutes);
app.use('/api/module-state', moduleStateRoutes);
app.use('/api/web-results', webResultsRoutes);
app.use('/api/notices', noticeRoutes);
app.use('/api/notifications', notificationRoutes);
app.use('/api/payroll', payrollRoutes);
app.use('/api/admin', adminResetRoutes);
app.use('/api/search', searchRoutes);
app.use('/api/student-documents', studentDocumentRoutes);
app.use('/api/teacher-documents', teacherDocumentRoutes);
app.use('/api/timetable', timetableRoutes);
app.use('/api/vault', vaultRoutes);

app.use((error, request, response, next) => {
  if (response.headersSent) {
    next(error);
    return;
  }

  const statusCode = error.statusCode || error.status || 500;
  const isCorsError = /^CORS blocked/i.test(error.message || '');

  console.error('[api:error]', {
    method: request.method,
    route: request.route?.path || 'unmatched',
    statusCode,
    errorName: error.name,
    errorCode: error.code,
  });

  response.status(statusCode).json({
    message: isCorsError ? 'Origin is not allowed by CORS policy.' : 'Internal server error.',
  });
});

await connectPostgres();
const stopBrevoOutboxWorker = startBrevoOutboxWorker();
const stopEventCleanup = scheduleEventCleanup();

// Events are transient: five days after an event finishes it (and its poster
// image) is removed automatically. Runs at boot, then once a day.
let shuttingDown = false;
const shutdown = (signal) => {
  if (shuttingDown) return;
  shuttingDown = true;
  console.log(`MGPS ERP API received ${signal}; shutting down gracefully.`);

  const timeout = setTimeout(() => {
    console.error('MGPS ERP API graceful shutdown timed out.');
    process.exit(1);
  }, 30_000);
  timeout.unref();

  void (async () => {
    try {
      await Promise.all([stopBrevoOutboxWorker(), stopEventCleanup()]);
      await new Promise((resolve) => io.close(resolve));
      await closePostgres();
      clearTimeout(timeout);
      process.exit(0);
    } catch (error) {
      clearTimeout(timeout);
      console.error('MGPS ERP API shutdown failed:', {
        name: error.name,
        code: error.code,
      });
      process.exit(1);
    }
  })();
};

process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));

server.listen(port, () => {
  console.log(`MGPS ERP API running on port ${port}`);
});
