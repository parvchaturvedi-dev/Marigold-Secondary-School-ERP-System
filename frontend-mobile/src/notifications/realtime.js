// Realtime socket manager (singleton). The backend sends invalidations to
// authenticated role rooms so clients can refetch state through authorized APIs.
// Mobile authenticates the
// socket handshake with the same Bearer token used for REST calls.
import { io } from "socket.io-client";
import { API_BASE_URL } from "../api/apiClient";

const SOCKET_ORIGIN = String(API_BASE_URL || "").replace(/\/api\/?$/, "");

let socket = null;
const listeners = new Set();
const REALTIME_EVENT_MODULES = {
  "mgps-academic-calendar-updated": "academic-calendar",
  "mgps-erp-applications-updated": "applications",
  "mgps-erp-assignments-updated": "assignments",
  "mgps-erp-attendance:updated": "attendance",
  "mgps-erp-auth-updated": "auth",
  "mgps-erp-class-info-updated": "class-info",
  "mgps-erp-exam-portal-updated": "exam-portal",
  "mgps-erp-examinations-updated": "examinations",
  "mgps-erp-examination-updated": "examinations",
  "mgps-erp-events-updated": "events",
  "mgps-erp-leave-requests-updated": "leave-requests",
  "mgps-erp-meetings-updated": "meetings",
  "mgps-erp-notifications-updated": "notifications",
  "mgps-timetable-updated": "timetable",
};

function notify(payload) {
  listeners.forEach((cb) => {
    try {
      cb(payload);
    } catch (err) {
      console.warn("realtime listener error", err?.message || err);
    }
  });
}

export function connectRealtime(token) {
  if (!token || !SOCKET_ORIGIN) return;
  // Reconnect fresh if the token changed (new login).
  if (socket) {
    if (socket.auth?.token === token && socket.connected) return;
    disconnectRealtime();
  }

  socket = io(SOCKET_ORIGIN, {
    // Allow polling fallback — Render may block plain ws upgrades.
    transports: ["polling", "websocket"],
    auth: { token },
    reconnection: true,
    reconnectionDelay: 3000,
    timeout: 10000,
  });

  socket.on("connect", () => notify({ eventName: "socket:connected" }));
  socket.on("realtime:event", (payload) => notify(payload || { eventName: "realtime:event" }));
  let lastConnectErrorAt = 0;
  socket.on("connect_error", (error) => {
    if (Date.now() - lastConnectErrorAt < 30000) return;
    lastConnectErrorAt = Date.now();
    console.warn("Realtime connection failed:", error?.message || error);
  });
}

export function disconnectRealtime() {
  if (!socket) return;
  try {
    socket.removeAllListeners();
    socket.disconnect();
  } catch (err) {
    console.warn("realtime disconnect error", err?.message || err);
  }
  socket = null;
}

// Subscribe to realtime events. Returns an unsubscribe function.
export function onRealtimeEvent(callback) {
  listeners.add(callback);
  return () => listeners.delete(callback);
}

export function isRealtimeConnected() {
  return Boolean(socket?.connected);
}

export function matchesRealtimeModule(payload, module) {
  if (payload?.eventName === "socket:connected") return true;
  if (payload?.eventName === "mgps-erp-data-updated") {
    return payload.detail?.module === module;
  }
  return REALTIME_EVENT_MODULES[payload?.eventName] === module;
}

const CLASS_INFO_NAMESPACES = new Set([
  "admin-class-management-classes",
  "admin-subjects-class-mapping",
  "admin-student-management-students",
  "admin-teacher-management-list",
]);

export function matchesRealtimeNamespace(payload, namespace) {
  if (payload?.eventName === "socket:connected") return true;
  if (payload?.eventName === `mgps-erp-module-state:${namespace}`) return true;
  return (
    payload?.eventName === "mgps-erp-class-info-updated" &&
    CLASS_INFO_NAMESPACES.has(namespace)
  );
}

export function isRealtimeDataEvent(payload) {
  return Boolean(payload?.eventName && payload.eventName !== "socket:connected");
}
