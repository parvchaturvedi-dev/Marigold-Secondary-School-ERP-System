import { AsyncLocalStorage } from 'node:async_hooks';

let realtimeServer = null;
const activeSocketsByUsername = new Map();
const realtimeRequestContext = new AsyncLocalStorage();

const REALTIME_ROLE_ROOMS = ['admin', 'clerk', 'teacher', 'student', 'employee'].map(
  (role) => `role:${role}`
);
const READ_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);
const REALTIME_FALLBACK_EXCLUSIONS = [
  /^\/api\/ai(?:\/|$)/,
  /^\/api\/search(?:\/|$)/,
  /^\/api\/whatsapp(?:\/|$)/,
  /^\/api\/notifications\/(?:register-token|unregister-token)(?:\/|$)/,
  /^\/api\/(?:public|media|scholarship-exams)(?:\/|$)/,
];
const REALTIME_EVENTS_BY_MODULE = {
  'academic-calendar': new Set(['mgps-academic-calendar-updated']),
  applications: new Set(['mgps-erp-applications-updated']),
  assignments: new Set(['mgps-erp-assignments-updated']),
  attendance: new Set(['mgps-erp-attendance:updated']),
  examinations: new Set(['mgps-erp-examinations-updated', 'mgps-erp-examination-updated']),
  'exam-portal': new Set(['mgps-erp-exam-portal-updated']),
  events: new Set(['mgps-erp-events-updated']),
  'leave-requests': new Set(['mgps-erp-leave-requests-updated']),
  meetings: new Set(['mgps-erp-meetings-updated']),
  notifications: new Set(['mgps-erp-notifications-updated']),
  notices: new Set(['mgps-erp-module-state:admin-notices-list']),
  timetable: new Set(['mgps-timetable-updated']),
};

const hasModuleRealtimeEvent = (module, eventNames) => {
  if (module === 'module-state') {
    return [...eventNames].some((eventName) =>
      eventName.startsWith('mgps-erp-module-state:')
    );
  }
  const expectedEvents = REALTIME_EVENTS_BY_MODULE[module];
  return expectedEvents ? [...eventNames].some((eventName) => expectedEvents.has(eventName)) : false;
};

export const setRealtimeServer = (io) => {
  realtimeServer = io;
};

export const trackRealtimeSocket = (socket) => {
  const username = socket.data.auth?.username;
  if (!username) return;

  const socketIds = activeSocketsByUsername.get(username) || new Set();
  socketIds.add(socket.id);
  activeSocketsByUsername.set(username, socketIds);

  socket.on('disconnect', () => {
    const currentSocketIds = activeSocketsByUsername.get(username);
    if (!currentSocketIds) return;

    currentSocketIds.delete(socket.id);
    if (currentSocketIds.size === 0) {
      activeSocketsByUsername.delete(username);
    }
  });
};

export const isUserActiveOnErp = (username = '') =>
  Boolean(username && activeSocketsByUsername.has(username));

export const realtimeRoleRoom = (role) => `role:${role}`;
export const realtimeScholarshipFamilyRoom = (familyId) =>
  `scholarship-family:${String(familyId)}`;

export const emitRealtimeInvalidation = (eventName, roles) => {
  const rooms = [...new Set(roles)].map(realtimeRoleRoom);
  emitRealtimeEvent(eventName, { invalidate: true }, rooms);
};

export const emitRealtimeEvent = (eventName, detail = null, targetRooms = null) => {
  const requestContext = realtimeRequestContext.getStore();
  if (requestContext && !requestContext.finished) requestContext.eventNames.add(eventName);
  if (!realtimeServer) return;

  const payload = {
    eventName,
    detail,
    timestamp: new Date().toISOString(),
  };

  if (targetRooms !== null) {
    realtimeServer.to(targetRooms).emit('realtime:event', payload);
    return;
  }

  realtimeServer.emit('realtime:event', payload);
};

export const realtimeMutationMiddleware = (request, response, next) => {
  const pathname = String(request.originalUrl || request.path || '').split('?')[0];
  const method = String(request.method || '').toUpperCase();
  const isAuthUserCreation =
    method === 'POST' && /^\/api\/auth\/users\/admins\/?$/.test(pathname);
  const isAuthUserUpdate =
    ['PATCH', 'DELETE'].includes(method) && /^\/api\/auth\/users\/[^/]+\/?$/.test(pathname);
  if (
    READ_METHODS.has(method) ||
    !pathname.startsWith('/api/') ||
    REALTIME_FALLBACK_EXCLUSIONS.some((pattern) => pattern.test(pathname)) ||
    (pathname.startsWith('/api/auth/') && !isAuthUserCreation && !isAuthUserUpdate)
  ) {
    next();
    return;
  }

  const module = pathname.slice('/api/'.length).split('/')[0];
  const requestContext = { eventNames: new Set(), finished: false };

  response.once('finish', () => {
    requestContext.finished = true;
    if (
      response.statusCode >= 200 &&
      response.statusCode < 300 &&
      !hasModuleRealtimeEvent(module, requestContext.eventNames)
    ) {
      emitRealtimeEvent('mgps-erp-data-updated', { module }, REALTIME_ROLE_ROOMS);
    }
  });

  realtimeRequestContext.run(requestContext, next);
};
