import { useEffect, useState } from "react";
import { AppState } from "react-native";
import { fetchDashboardSummary } from "../api/dashboardApi";
import { isRealtimeDataEvent, onRealtimeEvent } from "../notifications/realtime";

export function useDashboardSummary() {
  const [summary, setSummary] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    let mounted = true;
    let requestInFlight = false;
    let refreshRequested = false;
    let timer = null;
    let refreshTimer = null;

    async function loadSummary() {
      if (requestInFlight) {
        refreshRequested = true;
        return;
      }
      requestInFlight = true;
      try {
        const data = await fetchDashboardSummary();
        if (!mounted) return;
        setSummary(data);
        setError("");
      } catch (err) {
        if (!mounted) return;
        setError(err?.message || "Dashboard data could not be loaded.");
      } finally {
        requestInFlight = false;
        if (mounted) setLoading(false);
        if (mounted && refreshRequested) {
          refreshRequested = false;
          loadSummary();
        }
      }
    }

    const startPolling = () => {
      if (!timer) timer = setInterval(loadSummary, 30000);
    };
    const stopPolling = () => {
      if (!timer) return;
      clearInterval(timer);
      timer = null;
    };

    loadSummary();
    const unsubscribe = onRealtimeEvent((payload) => {
      if (!isRealtimeDataEvent(payload) || AppState.currentState !== "active") return;
      if (refreshTimer) clearTimeout(refreshTimer);
      refreshTimer = setTimeout(() => {
        refreshTimer = null;
        loadSummary();
      }, 250);
    });
    if (AppState.currentState === "active") startPolling();
    const subscription = AppState.addEventListener("change", (state) => {
      if (state === "active") {
        loadSummary();
        startPolling();
      } else {
        stopPolling();
      }
    });

    return () => {
      mounted = false;
      stopPolling();
      if (refreshTimer) clearTimeout(refreshTimer);
      unsubscribe();
      subscription.remove();
    };
  }, []);

  return { summary, loading, error };
}
