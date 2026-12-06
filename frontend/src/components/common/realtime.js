import { useEffect } from 'react';
import { io } from 'socket.io-client';
import { API_ORIGIN, getAuthToken } from './api';

let realtimeSocket = null;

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
    reconnectionAttempts: 5,
  });

  return realtimeSocket;
};

export const useRealtimeBridge = () => {
  useEffect(() => {
    let isArchiveMode = false;
    const handleRealtimeEvent = ({ eventName, detail, invalidate }) => {
      if (!eventName) return;
      window.dispatchEvent(
        new CustomEvent(eventName, {
          detail: invalidate ? { __moduleStateInvalidation: true } : detail,
        })
      );
    };

    let socket = null;
    const disconnectSocket = () => {
      if (!socket) return;
      socket.off('realtime:event', handleRealtimeEvent);
      socket.disconnect();
      if (realtimeSocket === socket) realtimeSocket = null;
      socket = null;
    };
    const connectSocket = () => {
      if (isArchiveMode || !getAuthToken()) return;
      if (!socket) {
        socket = getRealtimeSocket();
        socket?.on('realtime:event', handleRealtimeEvent);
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
      };
    }
    setArchiveMode(null);
    return () => {
      window.removeEventListener('mgps-erp-session-updated', handleSessionUpdate);
      socket?.off('realtime:event', handleRealtimeEvent);
    };
  }, []);
};
