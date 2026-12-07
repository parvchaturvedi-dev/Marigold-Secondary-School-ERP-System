// Real unread-notification count for the header badge. Refreshes on mount and
// whenever the backend broadcasts a realtime change.
import { useCallback, useEffect, useState } from "react";
import { apiRequest } from "../api/apiClient";
import { matchesRealtimeModule, onRealtimeEvent } from "../notifications/realtime";

export function useUnreadNotifications() {
  const [count, setCount] = useState(0);

  const load = useCallback(async () => {
    try {
      const payload = await apiRequest("/notifications");
      const list = Array.isArray(payload) ? payload : payload?.notifications || [];
      setCount(list.filter((item) => item?.unread).length);
    } catch {
      /* best-effort — leave the previous count */
    }
  }, []);

  useEffect(() => {
    let active = true;
    Promise.resolve().then(() => {
      if (active) load();
    });
    return () => {
      active = false;
    };
  }, [load]);

  useEffect(() => {
    let timer = null;
    const unsubscribe = onRealtimeEvent((payload) => {
      if (!matchesRealtimeModule(payload, "notifications")) return;
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => {
        timer = null;
        load();
      }, 250);
    });
    return () => {
      if (timer) clearTimeout(timer);
      unsubscribe();
    };
  }, [load]);

  return count;
}
