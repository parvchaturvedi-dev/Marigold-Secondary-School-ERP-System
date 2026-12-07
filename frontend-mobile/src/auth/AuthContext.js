import React, { createContext, useContext, useState, useEffect, useRef } from "react";
import { AppState } from "react-native";
import * as Notifications from "expo-notifications";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { loginApi } from "../api/authApi";
import { apiRequest, setUnauthorizedHandler } from "../api/apiClient";
import { getActiveStudentProfile, getTeacherProfile } from "../shared/profile";
import {
  registerForPushNotifications,
  setupNotificationHandler,
  getLastRegisteredToken,
  clearLastRegisteredToken,
} from "../notifications/registerPush";
import { connectRealtime, disconnectRealtime } from "../notifications/realtime";

const AuthContext = createContext(null);
const SESSION_KEY = "mgps_erp_auth_session";
const SESSION_REFRESH_INTERVAL_MS = 6 * 60 * 60 * 1000;

setupNotificationHandler();

async function registerPushToken() {
  try {
    const token = await registerForPushNotifications();
    if (token) {
      await apiRequest("/notifications/register-token", {
        method: "POST",
        body: JSON.stringify({ token }),
      });
    }
  } catch (error) {
    console.warn("Push token registration failed:", error?.message || error);
  }
}

function hydrateUser(session = {}) {
  const activeStudent = getActiveStudentProfile(session);
  const teacherProfile = session.role === "teacher" ? getTeacherProfile(session) : null;

  return {
    ...session,
    activeStudent: activeStudent || session.activeStudent,
    name:
      activeStudent?.displayName ||
      teacherProfile?.displayName ||
      session.displayName ||
      session.username,
  };
}

export function AuthProvider({ children }) {
  // Start with "splash" so the app doesn't flash login before checking session
  const [screen, setScreen] = useState("splash");
  const [user, setUser] = useState(null);
  const [maintenanceMode, setMaintenanceMode] = useState(false);
  const [selectedModule, setSelectedModule] = useState(null);
  const [loading, setLoading] = useState(false);
  const lastSessionRefreshRef = useRef(0);
  const sessionRefreshInFlightRef = useRef(false);
  const userRef = useRef(user);
  const isMaintenanceRestrictedRole = ["teacher", "clerk", "student"].includes(user?.role);

  useEffect(() => {
    userRef.current = user;
  }, [user]);

  function openNotificationInbox(role) {
    setSelectedModule("Notifications");
    setScreen(role === "student" ? "student-module" : "connected-module");
  }

  // Any 401 from the API auto-logs-out to the Login screen (session expired /
  // invalid after a fresh install) instead of leaving the user on an error.
  useEffect(() => {
    setUnauthorizedHandler(() => {
      AsyncStorage.removeItem(SESSION_KEY).catch(() => {});
      try {
        disconnectRealtime();
      } catch {
        /* noop */
      }
      setUser(null);
      setSelectedModule(null);
      setScreen("login");
    });
    return () => setUnauthorizedHandler(null);
  }, []);

  useEffect(() => {
    async function loadSession() {
      try {
        const sessionStr = await AsyncStorage.getItem(SESSION_KEY);

        if (!sessionStr) {
          // No saved session - show login
          setScreen("login");
          return;
        }

        const session = JSON.parse(sessionStr);

        if (!session || !session.role || !session.token) {
          // Corrupted/incomplete session - clear and show login
          await AsyncStorage.removeItem(SESSION_KEY);
          setScreen("login");
          return;
        }

        // OPTIMISTIC: trust the cached session and open the notification inbox.
        // The backend validation runs in the background — if it fails we log out.
        const cachedUser = hydrateUser(session);
        lastSessionRefreshRef.current = Date.now();
        setUser(cachedUser);
        if (session.mustChangePassword) {
          setSelectedModule(null);
          setScreen("password-change");
        } else {
          setSelectedModule(null);
          setScreen(`${session.role}-dashboard`);
        }
        if (session.mustChangePassword) {
          disconnectRealtime();
        } else {
          registerPushToken();
          connectRealtime(session.token);
        }

        // Fire-and-forget refresh (doesn't block the inbox from rendering).
        apiRequest("/auth/session")
          .then(async (serverSession) => {
            if (serverSession && serverSession.role && serverSession.username) {
              lastSessionRefreshRef.current = Date.now();
              setUser(hydrateUser(serverSession));
              if (serverSession.mustChangePassword) {
                setSelectedModule(null);
                setScreen("password-change");
              } else if (session.mustChangePassword) {
                setSelectedModule(null);
                setScreen(`${serverSession.role}-dashboard`);
              }
              await AsyncStorage.setItem(SESSION_KEY, JSON.stringify(serverSession));
              if (serverSession.mustChangePassword) {
                disconnectRealtime();
              } else {
                registerPushToken();
                connectRealtime(serverSession.token);
              }
            } else {
              // Server explicitly rejected — clear + go to login.
              await AsyncStorage.removeItem(SESSION_KEY);
              setUser(null);
              setScreen("login");
            }
          })
          .catch((validationError) => {
            // Network hiccup — keep the cached session; the user can retry.
            console.log("Session validation failed:", validationError?.message || validationError);
          });
      } catch (e) {
        console.error("Failed to load session:", e);
        await AsyncStorage.removeItem(SESSION_KEY).catch(() => {});
        setScreen("login");
      }
    }

    loadSession();
  }, []);

  useEffect(() => {
    if (!user?.token) return undefined;

    const refreshSession = async () => {
      const currentUser = userRef.current;
      if (!currentUser?.token || sessionRefreshInFlightRef.current) return;
      if (Date.now() - lastSessionRefreshRef.current < SESSION_REFRESH_INTERVAL_MS) return;

      sessionRefreshInFlightRef.current = true;
      try {
        const serverSession = await apiRequest("/auth/session");
        if (!serverSession?.token || serverSession.username !== currentUser.username) {
          await AsyncStorage.removeItem(SESSION_KEY);
          setUser(null);
          setSelectedModule(null);
          setScreen("login");
          disconnectRealtime();
          return;
        }

        const nextUser = hydrateUser(serverSession);
        await AsyncStorage.setItem(SESSION_KEY, JSON.stringify(serverSession));
        if (userRef.current?.username === serverSession.username) {
          setUser(nextUser);
          if (serverSession.mustChangePassword) {
            setSelectedModule(null);
            setScreen("password-change");
          } else if (currentUser.mustChangePassword) {
            setScreen(`${serverSession.role}-dashboard`);
          }
        }
        lastSessionRefreshRef.current = Date.now();
        if (serverSession.mustChangePassword) {
          disconnectRealtime();
        } else {
          connectRealtime(serverSession.token);
        }
      } catch (error) {
        console.warn("Session refresh failed; keeping the current session:", error?.message || error);
      } finally {
        sessionRefreshInFlightRef.current = false;
      }
    };

    const subscription = AppState.addEventListener("change", (nextState) => {
      if (nextState === "active") refreshSession();
    });
    const timer = setInterval(refreshSession, SESSION_REFRESH_INTERVAL_MS);
    return () => {
      subscription.remove();
      clearInterval(timer);
    };
  }, [user?.token]);

  useEffect(() => {
    if (!isMaintenanceRestrictedRole) return undefined;

    let active = true;
    const checkMaintenanceMode = async () => {
      try {
        const status = await apiRequest("/maintenance-mode");
        if (active) setMaintenanceMode(status?.enabled === true);
      } catch (error) {
        console.warn("Maintenance status check failed:", error?.message || error);
      }
    };

    checkMaintenanceMode();
    const timer = setInterval(checkMaintenanceMode, 10_000);
    const subscription = AppState.addEventListener("change", (nextState) => {
      if (nextState === "active") checkMaintenanceMode();
    });

    return () => {
      active = false;
      clearInterval(timer);
      subscription.remove();
    };
  }, [isMaintenanceRestrictedRole, user?.token]);

  async function login(username, password) {
    setLoading(true);

    try {
      const response = await loginApi(username, password);

      const role = response.role || "student";
      const sessionData = hydrateUser({ ...response, role });

      await AsyncStorage.setItem(SESSION_KEY, JSON.stringify(sessionData));
      setMaintenanceMode(false);
      lastSessionRefreshRef.current = Date.now();
      setUser(sessionData);
      if (sessionData.mustChangePassword) {
        setSelectedModule(null);
        setScreen("password-change");
        disconnectRealtime();
      } else {
        setSelectedModule(null);
        setScreen(`${role}-dashboard`);
        registerPushToken();
        connectRealtime(sessionData.token);
      }
    } catch (error) {
      // Re-throw so LoginScreen can show the error in an Alert
      throw error;
    } finally {
      setLoading(false);
    }
  }

  function openStudentModule(moduleName) {
    setSelectedModule(moduleName);
    setScreen("student-module");
  }

  function openConnectedModule(moduleName) {
    const isTimetable = moduleName === "Timetable" || String(moduleName || "").endsWith("> Timetable");
    // Admin/clerk get the timetable EDITOR (via the connected-module registry);
    // students/teachers get the read-only viewer.
    const canEditTimetable = user?.role === "admin" || user?.role === "clerk";
    if (isTimetable && !canEditTimetable) {
      setSelectedModule(moduleName);
      setScreen("timetable");
      return;
    }

    setSelectedModule(moduleName);
    setScreen("connected-module");
  }

  // Open the page a notification points at (its `linkPage`). Role-aware, mirrors
  // openStudentModule / openConnectedModule. Used by both a tapped push and a
  // tapped in-app notification row.
  function openNotificationTarget(linkPage) {
    const page = String(linkPage || "").trim();
    if (!page) return;
    // App tapped-open from a killed state before the session finished loading:
    // stash the target and route it once the user is hydrated (effect below).
    if (!user) {
      pendingLinkRef.current = page;
      return;
    }
    pendingLinkRef.current = null;
    if (page === "Dashboard") {
      goHome();
      return;
    }
    const isTimetable = page === "Timetable" || page.endsWith("> Timetable");
    const canEditTimetable = user.role === "admin" || user.role === "clerk";
    if (user.role === "student") {
      setSelectedModule(page);
      setScreen("student-module");
    } else if (isTimetable && !canEditTimetable) {
      setSelectedModule(page);
      setScreen("timetable");
    } else {
      setSelectedModule(page);
      setScreen("connected-module");
    }
  }

  // Keep a live ref so the push-tap listener (registered once) always routes with
  // the current user/role instead of a stale closure.
  const openTargetRef = useRef(openNotificationTarget);
  useEffect(() => {
    openTargetRef.current = openNotificationTarget;
  });

  // Route a notification tap that arrived before the session was ready, once the
  // user is hydrated.
  const pendingLinkRef = useRef(null);
  useEffect(() => {
    if (user && pendingLinkRef.current) {
      openTargetRef.current(pendingLinkRef.current);
    }
  }, [user]);

  // Route taps on push notifications (banner/lock-screen/action buttons) to the
  // linked page — including a tap that cold-launched the app from a killed state.
  useEffect(() => {
    const route = (response) => {
      const linkPage = response?.notification?.request?.content?.data?.linkPage;
      if (linkPage) openTargetRef.current(linkPage);
    };
    const sub = Notifications.addNotificationResponseReceivedListener(route);
    Notifications.getLastNotificationResponseAsync()
      .then((response) => {
        if (response) route(response);
      })
      .catch(() => {});
    return () => sub.remove();
  }, []);

  function goHome() {
    if (!user) {
      setScreen("login");
      return;
    }

    if (user.mustChangePassword) {
      setScreen("password-change");
      return;
    }

    const dashboardScreen = `${user.role}-dashboard`;
    setSelectedModule(null);
    setScreen((currentScreen) => {
      // Keep the app on the same dashboard instance instead of mounting a second
      // copy when the user taps Home from a module screen.
      return currentScreen === dashboardScreen ? currentScreen : dashboardScreen;
    });
  }

  async function completePasswordChange() {
    const nextUser = { ...userRef.current, mustChangePassword: false };
    setUser(nextUser);
    openNotificationInbox(nextUser.role);
    lastSessionRefreshRef.current = Date.now();
    await AsyncStorage.setItem(SESSION_KEY, JSON.stringify(nextUser));
    connectRealtime(nextUser.token);
  }

  async function logout() {
    // Detach this device's push token from the account BEFORE clearing the
    // session, so the next person to sign in on this device doesn't inherit the
    // previous user's push notifications. apiRequest reads the bearer token from
    // the still-present session, so this must run first.
    const pushToken = getLastRegisteredToken();
    if (pushToken) {
      try {
        await apiRequest("/notifications/unregister-token", {
          method: "POST",
          body: JSON.stringify({ token: pushToken }),
        });
      } catch (unregisterError) {
        console.warn("Push token unregister failed:", unregisterError?.message || unregisterError);
      }
      clearLastRegisteredToken();
    }
    try {
      await AsyncStorage.removeItem(SESSION_KEY);
    } catch (e) {
      console.error("Failed to clear session:", e);
    }
    disconnectRealtime();
    try { globalThis.__mgpsUsersCache = null; } catch { /* noop */ }
    setUser(null);
    setMaintenanceMode(false);
    setSelectedModule(null);
    setScreen("login");
  }

  async function selectStudent(studentId) {
    if (!user || !Array.isArray(user.studentProfiles)) return;
    const selected = user.studentProfiles.find((student) => student.id === studentId || student.admissionNumber === studentId);
    if (!selected) return;

    const nextUser = hydrateUser({
      ...user,
      selectedStudentId: selected.id || selected.admissionNumber,
      activeStudent: selected,
    });
    setUser(nextUser);
    await AsyncStorage.setItem(SESSION_KEY, JSON.stringify(nextUser));
  }

  return (
    <AuthContext.Provider
      value={{
        screen,
        setScreen,
        user,
        maintenanceMode: isMaintenanceRestrictedRole && maintenanceMode,
        selectedModule,
        loading,
        login,
        logout,
        completePasswordChange,
        openStudentModule,
        openTimetable: () => {
          setSelectedModule("Timetable");
          setScreen("timetable");
        },
        openConnectedModule,
        openNotificationTarget,
        selectStudent,
        goHome,
        goBack: goHome,
        setHome: goHome,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  return useContext(AuthContext);
}
