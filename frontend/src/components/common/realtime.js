import { useEffect } from 'react';
import { io } from 'socket.io-client';
import { API_ORIGIN, getAuthToken } from './api';

let realtimeSocket = null;

const MODULE_UPDATE_EVENTS = {
  'academic-calendar': 'mgps-academic-calendar-updated',
  applications: 'mgps-erp-applications-updated',
  assignments: 'mgps-erp-assignments-updated',
  attendance: 'mgps-erp-attendance:updated',
  examinations: 'mgps-erp-examination-updated',
  events: 'mgps-erp-events-updated',
  'leave-requests': 'mgps-erp-leave-requests-updated',
  meetings: 'mgps-erp-meetings-updated',
  notifications: 'mgps-erp-notifications-updated',
  timetable: 'mgps-timetable-updated',
};
const MODULES_TO_REFRESH_ON_RECONNECT = [
  ...Object.keys(MODULE_UPDATE_EVENTS),
  'auth',
  'fees',
  'inventory',
  'maintenance-mode',
  'notices',
  'payroll',
  'student-documents',
  'teacher-documents',
  'vault',
  'web-results',
];

const dispatchModuleUpdate = (module) => {
  window.dispatchEvent(
    new CustomEvent('mgps-erp-data-updated', {
      detail: { module },
    })
  );
  const moduleEvent = MODULE_UPDATE_EVENTS[module];
  if (moduleEvent) window.dispatchEvent(new Event(moduleEvent));
};

export const subscribeToRealtimeModules = (modules, callback) => {
  if (typeof window === 'undefined') return () => {};
  const moduleNames = new Set(modules);
  const handleUpdate = (event) => {
    if (moduleNames.has(event.detail?.module)) callback(event.detail);
  };
  window.addEventListener('mgps-erp-data-updated', handleUpdate);
  return () => window.removeEventListener('mgps-erp-data-updated', handleUpdate);
};

export const getRealtimeSocket = () => {
  if (typeof window === 'undefined') return null;
  if (realtimeSocket) return realtimeSocket;
  if (!getAuthToken()) return null;

  realtimeSocket = io(API_ORIGIN || window.location.origin, {
    path: '/socket.io',
    transports: ['websocket', 'polling'],
    tryAllTransports: true,
    withCredentials: true,
    auth: (callback) => callback({ token: getAuthToken() }),
    timeout: 20000,
  });

  return realtimeSocket;
};

export const useRealtimeBridge = () => {
  useEffect(() => {
    let isArchiveMode = false;
    let hasConnected = false;
    const handleRealtimeEvent = ({ eventName, detail, invalidate }) => {
      if (!eventName) return;
      const isInvalidation = invalidate === true || detail?.invalidate === true;
      if (eventName === 'mgps-erp-data-updated' && detail?.module) {
        dispatchModuleUpdate(detail.module);
        return;
      }
      window.dispatchEvent(
        new CustomEvent(eventName, {
          detail: isInvalidation ? { __moduleStateInvalidation: true } : detail,
        })
      );
    };
    const handleConnect = () => {
      if (!hasConnected) {
        hasConnected = true;
        return;
      }
      window.dispatchEvent(new Event('mgps-erp-reconnected'));
      MODULES_TO_REFRESH_ON_RECONNECT.forEach(dispatchModuleUpdate);
      [
        'mgps-erp-class-info-updated',
        'mgps-erp-scholarship-exams-updated',
        'mgps-erp-scholarship-students-updated',
        'mgps-erp-scholarship-attempts-updated',
        'mgps-erp-exam-portal-updated',
      ].forEach((eventName) => window.dispatchEvent(new Event(eventName)));
    };

    let socket = null;
    const disconnectSocket = () => {
      if (!socket) return;
      socket.off('realtime:event', handleRealtimeEvent);
      socket.off('connect', handleConnect);
      socket.disconnect();
      if (realtimeSocket === socket) realtimeSocket = null;
      socket = null;
    };
    const connectSocket = () => {
      if (isArchiveMode || !getAuthToken()) return;
      if (!socket) {
        socket = getRealtimeSocket();
        socket?.on('realtime:event', handleRealtimeEvent);
        socket?.on('connect', handleConnect);
        return;
      }
      socket.disconnect();
      socket.connect();
    };
    const handleSessionUpdate = (event) => {
      if (isArchiveMode) return;
      if (!event.detail?.username || !getAuthToken()) {
        disconnectSocket();
        return;
      }
      connectSocket();
    };
    const setArchiveMode = (activeSession) => {
      isArchiveMode = Boolean(activeSession);
      if (activeSession) {
        disconnectSocket();
        return;
      }
      connectSocket();
    };

    window.addEventListener('mgps-erp-session-updated', handleSessionUpdate);
    if (window.mgpsDesktop?.archives) {
      const unsubscribe = window.mgpsDesktop.archives.onActiveChanged(setArchiveMode);
      window.mgpsDesktop.archives.getActive().then(setArchiveMode).catch((error) => {
        console.error('Unable to load desktop session for realtime mode:', error);
      });
      return () => {
        unsubscribe();
        window.removeEventListener('mgps-erp-session-updated', handleSessionUpdate);
        socket?.off('realtime:event', handleRealtimeEvent);
        socket?.off('connect', handleConnect);
      };
    }
    setArchiveMode(null);
    return () => {
      window.removeEventListener('mgps-erp-session-updated', handleSessionUpdate);
      socket?.off('realtime:event', handleRealtimeEvent);
      socket?.off('connect', handleConnect);
    };
  }, []);
};
