import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  Modal,
  RefreshControl,
  ScrollView,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { LinearGradient } from "expo-linear-gradient";
import * as Location from "expo-location";

import PageHeader from "../components/cards/PageHeader";
import { useAuth } from "../auth/AuthContext";
import { matchesRealtimeModule, onRealtimeEvent } from "../notifications/realtime";
import { getDeviceIdentity } from "../api/deviceIdentity";
import { apiRequest } from "../api/apiClient";
import {
  clockAttendance,
  fetchAttendanceLogs,
  fetchAttendanceOverview,
  saveAttendanceSettings,
  saveStudentAttendanceBatch,
} from "../api/attendanceApi";
import { colors } from "../shared/theme/colors";
import { gradients, glassColors } from "../shared/theme/glass";
import AuroraBackground from "../shared/components/AuroraBackground";
import GlassCard from "../shared/components/GlassCard";
import {
  Banner,
  Card,
  DateField,
  Field,
  PrimaryButton,
  SectionTitle,
  Segmented,
  SmallButton,
  TextField,
  useBanner,
} from "./modules/shared/formKit";
import { useTheme } from "../theme/ThemeContext";
import MobileStaffAttendanceReport from "./MobileStaffAttendanceReport";
import FaceRegistrationQrScanner from "./FaceRegistrationQrScanner";

// Weekly-off toggles map day labels to JS getDay() weekday numbers (0 = Sunday).
const WEEKDAYS = [
  { n: 0, label: "Sun" },
  { n: 1, label: "Mon" },
  { n: 2, label: "Tue" },
  { n: 3, label: "Wed" },
  { n: 4, label: "Thu" },
  { n: 5, label: "Fri" },
  { n: 6, label: "Sat" },
];

const ATTENDANCE_TIMEZONE = "Asia/Kolkata";
const pad2 = (value) => String(value).padStart(2, "0");
const formatDateKey = (date, timezone = ATTENDANCE_TIMEZONE) => {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: timezone || ATTENDANCE_TIMEZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(date);
  const getPart = (type) => parts.find((part) => part.type === type)?.value || "";
  return `${getPart("year")}-${getPart("month")}-${getPart("day")}`;
};
const todayKey = () => formatDateKey(new Date());
const addDays = (dateKey, days) => {
  const date = new Date(`${dateKey}T00:00:00.000Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
};
const formatClockTime = (value, timezone = ATTENDANCE_TIMEZONE) => {
  if (!value) return "--";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return String(value);
  return date.toLocaleTimeString([], {
    hour: "2-digit",
    minute: "2-digit",
    timeZone: timezone || ATTENDANCE_TIMEZONE,
  });
};
const normalize = (value = "") => String(value || "").trim();
const isPresentStatus = (status) => ["present", "manual", "half-day"].includes(status);
const toCoordinate = (value) =>
  value === null || value === undefined || (typeof value === "string" && !value.trim())
    ? Number.NaN
    : Number(value);

function distanceMeters(pointA = {}, pointB = {}) {
  const lat1 = toCoordinate(pointA.latitude);
  const lon1 = toCoordinate(pointA.longitude);
  const lat2 = toCoordinate(pointB.latitude);
  const lon2 = toCoordinate(pointB.longitude);
  if (
    !Number.isFinite(lat1) ||
    !Number.isFinite(lon1) ||
    !Number.isFinite(lat2) ||
    !Number.isFinite(lon2) ||
    lat1 < -90 ||
    lat1 > 90 ||
    lat2 < -90 ||
    lat2 > 90 ||
    lon1 < -180 ||
    lon1 > 180 ||
    lon2 < -180 ||
    lon2 > 180
  ) {
    return null;
  }

  const radius = 6371000;
  const toRad = (degree) => (degree * Math.PI) / 180;
  const deltaLat = toRad(lat2 - lat1);
  const deltaLon = toRad(lon2 - lon1);
  const a =
    Math.sin(deltaLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(deltaLon / 2) ** 2;
  return 2 * radius * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

async function getLocation() {
  const nativeAttendance = globalThis.MGPSAttendanceDevice;
  if (nativeAttendance?.getLocation) {
    return nativeAttendance.getLocation();
  }

  // Preferred path: expo-location.
  const { status } = await Location.requestForegroundPermissionsAsync();
  if (status !== "granted") {
    throw new Error("Location permission is required for attendance.");
  }
  const position = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.High });
  return {
    latitude: position.coords.latitude,
    longitude: position.coords.longitude,
    isMockLocation: Boolean(position.mocked),
  };
}

export default function AttendanceScreen({ role, onBack }) {
  const { user, goBack } = useAuth();
  const clockBanner = useBanner();
  const settingsBanner = useBanner();
  const isSelfClockRole = ["clerk", "teacher", "employee"].includes(role);
  // Desk sub-menu tab. admin: students | staff | manage. clerk/teacher: my | class.
  const [activeTab, setActiveTab] = useState(role === "admin" ? "students" : "my");
  const [clockStatus, setClockStatus] = useState(null);
  const [clockStatusLoading, setClockStatusLoading] = useState(isSelfClockRole);
  const [clockStatusError, setClockStatusError] = useState("");
  const [date, setDate] = useState(todayKey());
  const [selectedClass, setSelectedClass] = useState("");
  const [overview, setOverview] = useState(null);
  const [logs, setLogs] = useState([]);
  const [classOptions, setClassOptions] = useState([]);
  const [draft, setDraft] = useState({});
  const [settingsDraft, setSettingsDraft] = useState({});
  const [locationState, setLocationState] = useState({ checking: false, point: null, message: "" });
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [calendarOpen, setCalendarOpen] = useState(false);
  const [overrideToken, setOverrideToken] = useState("");
  const settingsDraftBaseline = useRef(null);

  const isAdmin = role === "admin";
  const isClerk = role === "clerk";
  const isTeacher = role === "teacher";
  const isStudent = role === "student";
  const isEmployee = role === "employee";
  const isStaffClockRole = isSelfClockRole;
  const [faceRegistrationScannerOpen, setFaceRegistrationScannerOpen] = useState(false);
  const teacherClass = normalize(user?.assignedClassTeacherFor || user?.teacherProfile?.assignedClassTeacherFor);
  const canEditStudents = isAdmin || isClerk || (isTeacher && Boolean(teacherClass));

  const fetchAttendanceData = useCallback(async () => {
    if (isEmployee) {
      const settingsPayload = await apiRequest("/attendance/settings");
      return {
        overview: { settings: settingsPayload, roster: [] },
        logs: [],
        draft: {},
        classOptions: [],
        settingsDraft: null,
        defaultClass: "",
      };
    }

    const [overviewPayload, logPayload] = await Promise.all([
      isStudent
        ? Promise.resolve(null)
        : fetchAttendanceOverview({ date, className: isTeacher ? teacherClass : undefined }),
      isStudent
        ? fetchAttendanceLogs({ period: "yearly", entityType: "student" })
        : Promise.resolve({ logs: [] }),
    ]);

    const roster = overviewPayload?.roster || [];
    const draftState = {};
    roster.forEach((student) => {
      draftState[student.entityId] = isPresentStatus(student.todayLog?.status) ? "present" : "absent";
    });
    const settingsDraftData = overviewPayload?.settings
      ? {
          schoolAddress: overviewPayload.settings.schoolAddress || "",
          geofenceLatitude: String(overviewPayload.settings.geofenceLatitude ?? ""),
          geofenceLongitude: String(overviewPayload.settings.geofenceLongitude ?? ""),
          geofenceRadiusMeters: String(overviewPayload.settings.geofenceRadiusMeters || 50),
          authorizedWifiBssid: overviewPayload.settings.authorizedWifiBssid || "",
          enforceReceptionQr: overviewPayload.settings.enforceReceptionQr === true,
          presentUntil: overviewPayload.settings.presentUntil || "08:30",
          halfDayUntil: overviewPayload.settings.halfDayUntil || "10:30",
          closeAfter: overviewPayload.settings.closeAfter || "11:00",
          allowTeacherQrScan: overviewPayload.settings.allowTeacherQrScan !== false,
          studentSessionStart: overviewPayload.settings.studentSessionStart || "",
          studentSessionEnd: overviewPayload.settings.studentSessionEnd || "",
          teacherSessionStart: overviewPayload.settings.teacherSessionStart || "",
          teacherSessionEnd: overviewPayload.settings.teacherSessionEnd || "",
          studentWeeklyOffDays: Array.isArray(overviewPayload.settings.studentWeeklyOffDays)
            ? overviewPayload.settings.studentWeeklyOffDays
            : [],
          teacherWeeklyOffDays: Array.isArray(overviewPayload.settings.teacherWeeklyOffDays)
            ? overviewPayload.settings.teacherWeeklyOffDays
            : [],
          offDays: Array.isArray(overviewPayload.settings.offDays) ? overviewPayload.settings.offDays : [],
        }
      : null;
    return {
      overview: overviewPayload,
      logs: logPayload.logs || [],
      draft: draftState,
      classOptions: Array.from(new Set(roster.map((row) => row.className).filter(Boolean))).sort(),
      settingsDraft: settingsDraftData,
      defaultClass: !isTeacher ? roster.find((student) => student.className)?.className || "" : "",
    };
  }, [date, isEmployee, isStudent, isTeacher, teacherClass]);

  const applyAttendanceData = useCallback((data) => {
    setOverview(data.overview);
    setLogs(data.logs);
    setDraft(data.draft);
    if (data.classOptions) setClassOptions(data.classOptions);
    if (data.settingsDraft) {
      settingsDraftBaseline.current = data.settingsDraft;
      setSettingsDraft(data.settingsDraft);
    }
    if (data.defaultClass) setSelectedClass((current) => current || data.defaultClass);
  }, []);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      applyAttendanceData(await fetchAttendanceData());
    } catch (error) {
      Alert.alert("Attendance", error.message);
    } finally {
      setLoading(false);
    }
  }, [applyAttendanceData, fetchAttendanceData]);

  useEffect(() => {
    let active = true;
    Promise.resolve()
      .then(() => {
        if (active) setLoading(true);
        return fetchAttendanceData();
      })
      .then((data) => {
        if (active) applyAttendanceData(data);
      })
      .catch((error) => {
        if (active) Alert.alert("Attendance", error.message);
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [applyAttendanceData, fetchAttendanceData]);

  const fetchClockStatus = useCallback(
    () => (isSelfClockRole ? apiRequest("/attendance/my-clock-status") : Promise.resolve(null)),
    [isSelfClockRole]
  );
  const refetchClockStatus = useCallback(async () => {
    if (!isSelfClockRole) return;
    setClockStatusLoading(true);
    setClockStatusError("");
    try {
      const payload = await fetchClockStatus();
      setClockStatus(payload || null);
      setClockStatusError("");
    } catch (error) {
      setClockStatus(null);
      setClockStatusError(error.message || "Could not load attendance clock status.");
    } finally {
      setClockStatusLoading(false);
    }
  }, [fetchClockStatus, isSelfClockRole]);

  useEffect(() => {
    if (!isSelfClockRole) return undefined;
    let active = true;
    fetchClockStatus()
      .then((payload) => {
        if (active) {
          setClockStatus(payload || null);
          setClockStatusError("");
        }
      })
      .catch((error) => {
        if (active) {
          setClockStatus(null);
          setClockStatusError(error.message || "Could not load attendance clock status.");
        }
      })
      .finally(() => {
        if (active) setClockStatusLoading(false);
      });

    return () => {
      active = false;
    };
  }, [fetchClockStatus, isSelfClockRole]);

  useEffect(() => {
    let timer = null;
    const unsubscribe = onRealtimeEvent((event) => {
      if (!matchesRealtimeModule(event, "attendance") || saving) return;
      if (timer) clearTimeout(timer);
      timer = setTimeout(async () => {
        timer = null;
        try {
          const data = await fetchAttendanceData();
          setOverview(data.overview);
          setLogs(data.logs);
          setDraft((current) => ({ ...data.draft, ...current }));
          if (data.classOptions) setClassOptions(data.classOptions);
          if (data.defaultClass) {
            setSelectedClass((current) => current || data.defaultClass);
          }
          if (data.settingsDraft) {
            setSettingsDraft((current) => {
              const isDirty =
                settingsDraftBaseline.current &&
                JSON.stringify(current) !== JSON.stringify(settingsDraftBaseline.current);
              settingsDraftBaseline.current = data.settingsDraft;
              return isDirty ? current : data.settingsDraft;
            });
          }
          if (isSelfClockRole) {
            const status = await fetchClockStatus();
            setClockStatus(status || null);
            setClockStatusError("");
          }
        } catch (error) {
          console.warn("Realtime attendance refresh failed:", error?.message || error);
        }
      }, 250);
    });

    return () => {
      if (timer) clearTimeout(timer);
      unsubscribe();
    };
  }, [fetchAttendanceData, fetchClockStatus, isSelfClockRole, saving]);

  const settings = overview?.settings || {};
  const className = isTeacher ? teacherClass : selectedClass;
  const classNames = useMemo(() => {
    const names = new Set([
      ...classOptions,
      ...(overview?.roster || []).map((student) => student.className).filter(Boolean),
    ]);
    return Array.from(names).sort();
  }, [classOptions, overview?.roster]);

  const roster = useMemo(() => {
    return (overview?.roster || [])
      .filter((student) => !className || student.className === className)
      .sort((a, b) => Number(a.rollNo || 0) - Number(b.rollNo || 0));
  }, [className, overview?.roster]);

  const studentLogs = useMemo(() => {
    const activeIds = new Set(
      (user?.studentProfiles || [])
        .map((student) => normalize(student.admissionNumber || student.id).toUpperCase())
        .filter(Boolean)
    );
    return logs.filter((log) => !activeIds.size || activeIds.has(normalize(log.entityId || log.admissionNumber).toUpperCase()));
  }, [logs, user?.studentProfiles]);

  const monthDays = useMemo(() => {
    const [year, month] = todayKey().split("-").map(Number);
    const days = new Date(Date.UTC(year, month, 0)).getUTCDate();
    const byDate = new Map(studentLogs.map((log) => [log.attendanceDate, log]));
    return Array.from({ length: days }, (_, index) => {
      const day = index + 1;
      const key = `${year}-${pad2(month)}-${pad2(day)}`;
      const weekday = new Date(`${key}T00:00:00.000Z`).getUTCDay();
      const log = byDate.get(key);
      return { day, key, status: log?.status || (weekday === 0 ? "holiday" : "none") };
    });
  }, [studentLogs]);

  const studentMetrics = useMemo(() => {
    const working = studentLogs.length || monthDays.filter((item) => item.status !== "holiday").length;
    const present = studentLogs.filter((log) => isPresentStatus(log.status)).length;
    const absent = studentLogs.filter((log) => log.status === "absent").length;
    const percentage = working ? Math.round((present / working) * 100) : 0;
    return { working, present, absent, percentage };
  }, [monthDays, studentLogs]);

  async function checkLocation() {
    setLocationState({ checking: true, point: null, message: "" });
    try {
      const schoolPoint = {
        latitude: toCoordinate(settings.geofenceLatitude),
        longitude: toCoordinate(settings.geofenceLongitude),
      };
      if (
        !Number.isFinite(schoolPoint.latitude) ||
        !Number.isFinite(schoolPoint.longitude) ||
        schoolPoint.latitude < -90 ||
        schoolPoint.latitude > 90 ||
        schoolPoint.longitude < -180 ||
        schoolPoint.longitude > 180
      ) {
        throw new Error("School location is not configured. Ask an admin to set the attendance geofence.");
      }

      const point = await getLocation();
      const distance = distanceMeters(point, schoolPoint);
      if (distance === null) {
        throw new Error("Could not get a valid GPS location. Check location services and try again.");
      }
      const radius = Number(settings.geofenceRadiusMeters || 50);
      const inside = distance <= radius;
      setLocationState({
        checking: false,
        point: { ...point, distance: Math.round(distance), inside },
        message: inside ? "GPS verified inside school boundary." : "Out of school boundary.",
      });
    } catch (error) {
      setLocationState({ checking: false, point: null, message: error.message });
    }
  }

  async function handleClock(action) {
    clockBanner.clear();
    const point = locationState.point;
    if (!point?.inside) {
      clockBanner.showError("Please verify GPS inside the school boundary first.");
      return;
    }
    if (point.isMockLocation) {
      clockBanner.showError("Mock location detected. Disable it and try again.");
      return;
    }

    setSaving(true);
    try {
      const device = await getDeviceIdentity();
      const payload = await clockAttendance({
        action,
        source: isTeacher ? "teacher-mobile" : role === "employee" ? "employee-self" : "clerk-self",
        requiresGeofence: true,
        gpsLatitude: point.latitude,
        gpsLongitude: point.longitude,
        isMockLocation: false,
        deviceId: device.deviceId,
        deviceType: device.deviceType,
        metadata: {
          latitude: point.latitude,
          longitude: point.longitude,
          isMockLocation: false,
        },
      });
      clockBanner.showSuccess(payload.message || "Attendance recorded.");
      if (action === "clock-in") {
        setLocationState({
          checking: false,
          point: null,
          message: "Clock-in complete. Check school boundary again before clocking out.",
        });
      }
      // Refetch the once-per-day clock state so the UI collapses to the next
      // valid action (or the "done for today" card). Also refresh overview.
      await refetchClockStatus();
      load();
    } catch (error) {
      // The clock endpoint now returns 409 for already-clocked-in / clock-in-first
      // / already-clocked-out. apiRequest surfaces the server message — show it as
      // a friendly banner and resync the status so buttons reflect reality.
      clockBanner.showError(error.message || "Could not record attendance.");
      if (action === "clock-in") {
        setLocationState({
          checking: false,
          point: null,
          message: "Check school boundary again before clocking out.",
        });
      }
      await refetchClockStatus();
    } finally {
      setSaving(false);
    }
  }

  async function handleSaveSettings() {
    settingsBanner.clear();
    setSaving(true);
    try {
      await saveAttendanceSettings({
        ...settingsDraft,
        geofenceLatitude: String(settingsDraft.geofenceLatitude ?? "").trim()
          ? Number(settingsDraft.geofenceLatitude)
          : null,
        geofenceLongitude: String(settingsDraft.geofenceLongitude ?? "").trim()
          ? Number(settingsDraft.geofenceLongitude)
          : null,
        geofenceRadiusMeters: Number(settingsDraft.geofenceRadiusMeters || 50),
      });
      // The backend returns 400 when a locked session start is changed — that
      // reaches the catch below. Success covers security + session/holiday config.
      settingsBanner.showSuccess("Attendance settings saved.");
      load();
    } catch (error) {
      settingsBanner.showError(error.message || "Could not save attendance settings.");
    } finally {
      setSaving(false);
    }
  }

  async function handleSaveRegister() {
    if (!className) {
      Alert.alert("Class required", "Select a class before saving attendance.");
      return;
    }
    if (isTeacher && date !== todayKey() && !overrideToken.trim()) {
      Alert.alert("Admin override required", "Historical edits require an Admin override token.");
      return;
    }

    setSaving(true);
    try {
      const payload = await saveStudentAttendanceBatch({
        attendanceDate: date,
        className,
        adminOverrideToken: overrideToken,
        records: roster.map((student) => ({
          entityId: student.entityId,
          admissionNumber: student.admissionNumber,
          status: draft[student.entityId] === "absent" ? "absent" : "present",
        })),
      });
      Alert.alert("Attendance", payload.message || "Attendance saved.");
      load();
    } catch (error) {
      Alert.alert("Attendance", error.message);
    } finally {
      setSaving(false);
    }
  }

  function resetDraft() {
    const next = {};
    roster.forEach((student) => {
      next[student.entityId] = isPresentStatus(student.todayLog?.status) ? "present" : "absent";
    });
    setDraft(next);
  }

  const deskTabs = isAdmin
    ? [
        { value: "students", label: "Students" },
        { value: "staff", label: "Staff" },
        { value: "manage", label: "Manage" },
      ]
    : isEmployee
      ? [{ value: "my", label: "My Attendance" }]
      : [
        { value: "my", label: "My Attendance" },
        { value: "class", label: "Class" },
      ];
  // The register (with its sticky Save bar) lives on the "students" tab for admin
  // and the "class" tab for clerk/teacher.
  const registerTabActive = isAdmin ? activeTab === "students" : activeTab === "class";

  if (loading && !overview && !isStudent) {
    return (
      <View style={{ flex: 1 }}>
        <AuroraBackground />
        <AttendanceHeader
          onBack={onBack || (isStaffClockRole ? goBack : null)}
          showFaceScanner={isStaffClockRole}
          onScanFaceRegistration={() => setFaceRegistrationScannerOpen(true)}
        />
        <View style={{ flex: 1, alignItems: "center", justifyContent: "center" }}>
          <ActivityIndicator color={colors.primaryDark} size="large" />
        </View>
      </View>
    );
  }

  return (
    <View style={{ flex: 1 }}>
      <AuroraBackground />
      <AttendanceHeader
        onBack={onBack || (isStaffClockRole ? goBack : null)}
        showFaceScanner={isStaffClockRole}
        onScanFaceRegistration={() => setFaceRegistrationScannerOpen(true)}
      />
      <ScrollView
        refreshControl={<RefreshControl refreshing={loading} onRefresh={load} />}
        contentContainerStyle={{ padding: 16, paddingBottom: canEditStudents && registerTabActive ? 112 : 28 }}
      >
        {isStudent ? (
          <StudentLedger metrics={studentMetrics} monthDays={monthDays} logs={studentLogs} />
        ) : (
          <>
            {deskTabs.length > 1 && (
              <View style={{ marginBottom: 14 }}>
                <Segmented options={deskTabs} value={activeTab} onChange={setActiveTab} />
              </View>
            )}

            {/* ---- Admin: Students Attendance ---- */}
            {isAdmin && activeTab === "students" && (
              <RegisterCard
                isAdmin={isAdmin}
                isClerk={isClerk}
                isTeacher={isTeacher}
                date={date}
                setDate={setDate}
                calendarOpen={calendarOpen}
                setCalendarOpen={setCalendarOpen}
                className={className}
                selectedClass={selectedClass}
                setSelectedClass={setSelectedClass}
                classNames={classNames}
                roster={roster}
                draft={draft}
                setDraft={setDraft}
                overrideToken={overrideToken}
                setOverrideToken={setOverrideToken}
              />
            )}

            {/* ---- Admin: Staff Attendance (self-contained sibling) ---- */}
            {isAdmin && activeTab === "staff" && <MobileStaffAttendanceReport />}

            {/* ---- Admin: Attendance Management (settings + summary) ---- */}
            {isAdmin && activeTab === "manage" && (
              <>
                {!!settingsBanner.error && <Banner type="error" message={settingsBanner.error} />}
                {!!settingsBanner.success && <Banner type="success" message={settingsBanner.success} />}
                <SecurityConfigurator
                  settingsDraft={settingsDraft}
                  setSettingsDraft={setSettingsDraft}
                  onSave={handleSaveSettings}
                  saving={saving}
                />
                <SessionHolidayConfigurator
                  settingsDraft={settingsDraft}
                  setSettingsDraft={setSettingsDraft}
                  savedSettings={settings}
                  onSave={handleSaveSettings}
                  saving={saving}
                />
              </>
            )}

            {/* ---- Clerk / Teacher: My Attendance (self clock-in/out) ---- */}
            {(isClerk || isTeacher || isEmployee) && activeTab === "my" && (
              <ClockCard
                role={role}
                locationState={locationState}
                onCheck={checkLocation}
                onClock={handleClock}
                saving={saving}
                status={clockStatus}
                statusLoading={clockStatusLoading}
                statusError={clockStatusError}
                onRefreshStatus={refetchClockStatus}
                banner={clockBanner}
                timezone={settings.timezone}
              />
            )}

            {/* ---- Clerk / Teacher: Class Attendance (register) ---- */}
            {(isClerk || isTeacher) && activeTab === "class" && (
              isTeacher && !teacherClass ? (
                <AccessDenied />
              ) : (
                <>
                  <RoleSummary roleSummary={overview?.roleSummary} counts={overview?.counts} />
                  <RegisterCard
                    isAdmin={isAdmin}
                    isClerk={isClerk}
                    isTeacher={isTeacher}
                    date={date}
                    setDate={setDate}
                    calendarOpen={calendarOpen}
                    setCalendarOpen={setCalendarOpen}
                    className={className}
                    selectedClass={selectedClass}
                    setSelectedClass={setSelectedClass}
                    classNames={classNames}
                    roster={roster}
                    draft={draft}
                    setDraft={setDraft}
                    overrideToken={overrideToken}
                    setOverrideToken={setOverrideToken}
                  />
                </>
              )
            )}
          </>
        )}
      </ScrollView>

      {canEditStudents && registerTabActive && roster.length > 0 && (
        <View style={styles.stickyBar}>
          <ActionButton label="Cancel" color="#64748B" onPress={load} />
          <ActionButton label="Reset" color="#F97316" onPress={resetDraft} />
          <ActionButton label="Save" color="#16A34A" onPress={handleSaveRegister} disabled={saving} />
        </View>
      )}
      {isStaffClockRole && (
        <FaceRegistrationQrScanner
          visible={faceRegistrationScannerOpen}
          onClose={() => setFaceRegistrationScannerOpen(false)}
          onCompleted={(displayName) => {
            setFaceRegistrationScannerOpen(false);
            Alert.alert("Face registration", `${displayName}'s face was registered securely.`);
          }}
        />
      )}
    </View>
  );
}

function AttendanceHeader({ onBack, showFaceScanner = false, onScanFaceRegistration }) {
  if (!onBack && !showFaceScanner) return <PageHeader title="Attendance" />;
  return (
    <View
      style={{
        paddingTop: 46,
        paddingHorizontal: 18,
        paddingBottom: 14,
        backgroundColor: "transparent",
        flexDirection: "row",
        alignItems: "center",
        justifyContent: "space-between",
      }}
    >
      <TouchableOpacity onPress={onBack} style={styles.headerButton}>
        <Ionicons name="arrow-back" size={22} color={colors.primary} />
      </TouchableOpacity>
      <Text style={{ fontSize: 18, fontWeight: "900", color: "#0F172A" }}>Attendance</Text>
      <TouchableOpacity
        onPress={showFaceScanner ? onScanFaceRegistration : onBack}
        accessibilityLabel={showFaceScanner ? "Scan face registration QR" : "Go home"}
        style={styles.headerButton}
      >
        <Ionicons name={showFaceScanner ? "qr-code-outline" : "home"} size={22} color={colors.primary} />
      </TouchableOpacity>
    </View>
  );
}

function RoleSummary({ roleSummary = {}, counts = {} }) {
  const cards = [
    ["Clerk Attendance Summary", roleSummary.clerk],
    ["Teacher Attendance Summary", roleSummary.teacher],
    ["Student Attendance Summary", roleSummary.student || counts],
  ];
  return (
    <GlassCard style={styles.card}>
      {cards.map(([title, data]) => (
        <View key={title} style={styles.metricCard}>
          <Text style={styles.metricTitle}>{title}</Text>
          <View style={styles.metricRow}>
            <Metric label="P" value={data?.present || 0} color="#16A34A" />
            <Metric label="A" value={data?.absent || 0} color="#DC2626" />
            <Metric label="L" value={data?.late || data?.["half-day"] || 0} color="#D97706" />
          </View>
        </View>
      ))}
    </GlassCard>
  );
}

function Metric({ label, value, color }) {
  return (
    <View style={{ alignItems: "center" }}>
      <Text style={{ color, fontSize: 22, fontWeight: "900" }}>{value}</Text>
      <Text style={{ color: "#64748B", fontWeight: "900" }}>{label}</Text>
    </View>
  );
}

function SecurityConfigurator({ settingsDraft, setSettingsDraft, onSave, saving }) {
  return (
    <GlassCard style={styles.card}>
      <Text style={styles.cardTitle}>Geofencing and Security</Text>
      <Input label="School address" value={settingsDraft.schoolAddress} onChangeText={(value) => setSettingsDraft((draft) => ({ ...draft, schoolAddress: value }))} />
      <View style={{ flexDirection: "row", gap: 10 }}>
        <Input label="Latitude" value={settingsDraft.geofenceLatitude} keyboardType="numeric" onChangeText={(value) => setSettingsDraft((draft) => ({ ...draft, geofenceLatitude: value }))} />
        <Input label="Longitude" value={settingsDraft.geofenceLongitude} keyboardType="numeric" onChangeText={(value) => setSettingsDraft((draft) => ({ ...draft, geofenceLongitude: value }))} />
      </View>
      <TouchableOpacity
        onPress={async () => {
          try {
            const loc = await getLocation();
            if (loc?.isMockLocation) {
              Alert.alert("Mock location", "Mock location provider detected. Disable it and try again.");
              return;
            }
            setSettingsDraft((draft) => ({
              ...draft,
              geofenceLatitude: String(loc.latitude.toFixed(6)),
              geofenceLongitude: String(loc.longitude.toFixed(6)),
            }));
            Alert.alert("Location captured", `Lat ${loc.latitude.toFixed(6)}, Lng ${loc.longitude.toFixed(6)}`);
          } catch (err) {
            Alert.alert("Location error", err?.message || "Could not fetch location.");
          }
        }}
        style={{
          flexDirection: "row",
          alignItems: "center",
          justifyContent: "center",
          gap: 8,
          minHeight: 44,
          borderRadius: 12,
          backgroundColor: "rgba(99,102,241,0.14)",
          marginBottom: 14,
        }}
      >
        <Ionicons name="locate-outline" size={18} color={colors.primary} />
        <Text style={{ color: colors.primary, fontWeight: "900" }}>Use My Current Location as School</Text>
      </TouchableOpacity>
      <Text style={styles.label}>Allowed Radius (metres)</Text>
      <View style={{ flexDirection: "row", gap: 8, marginBottom: 12 }}>
        {["25", "50", "100"].map((radius) => (
          <TouchableOpacity
            key={radius}
            onPress={() => setSettingsDraft((draft) => ({ ...draft, geofenceRadiusMeters: radius }))}
            style={[styles.pill, settingsDraft.geofenceRadiusMeters === radius && styles.pillActive]}
          >
            <Text style={[styles.pillText, settingsDraft.geofenceRadiusMeters === radius && styles.pillTextActive]}>{radius}m</Text>
          </TouchableOpacity>
        ))}
      </View>
      <Input label="Authorized WiFi BSSID" value={settingsDraft.authorizedWifiBssid} onChangeText={(value) => setSettingsDraft((draft) => ({ ...draft, authorizedWifiBssid: value }))} />
      <ToggleRow
        label="Enforce QR scanning at reception"
        active={settingsDraft.enforceReceptionQr}
        onPress={() => setSettingsDraft((draft) => ({ ...draft, enforceReceptionQr: !draft.enforceReceptionQr }))}
      />
      <TouchableOpacity onPress={onSave} disabled={saving} activeOpacity={0.85} style={{ borderRadius: 16, overflow: "hidden" }}>
        <LinearGradient colors={gradients.primary} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={styles.primaryButton}>
          <Ionicons name="shield-checkmark-outline" size={20} color="#fff" />
          <Text style={styles.primaryButtonText}>Save Security Config</Text>
        </LinearGradient>
      </TouchableOpacity>
    </GlassCard>
  );
}

function SessionHolidayConfigurator({ settingsDraft, setSettingsDraft, savedSettings = {}, onSave, saving }) {
  const { palette } = useTheme();
  const [scope, setScope] = useState("student");
  const [offDate, setOffDate] = useState("");
  const [offReason, setOffReason] = useState("");
  const [closureDate, setClosureDate] = useState("");
  const [closureReason, setClosureReason] = useState("");

  const isTeacherPanel = scope === "teacher";
  const startKey = isTeacherPanel ? "teacherSessionStart" : "studentSessionStart";
  const endKey = isTeacherPanel ? "teacherSessionEnd" : "studentSessionEnd";
  const weeklyKey = isTeacherPanel ? "teacherWeeklyOffDays" : "studentWeeklyOffDays";

  const savedStart = isTeacherPanel ? savedSettings.teacherSessionStart : savedSettings.studentSessionStart;
  const startLocked = Boolean(savedStart) && savedStart <= todayKey();

  const weeklyOff = Array.isArray(settingsDraft[weeklyKey]) ? settingsDraft[weeklyKey] : [];
  const offDays = Array.isArray(settingsDraft.offDays) ? settingsDraft.offDays : [];
  const visibleOffDays = offDays
    .map((entry, index) => ({ ...entry, index }))
    .filter((entry) => entry.scope === scope || entry.scope === "both");

  const patch = (key, value) => setSettingsDraft((draft) => ({ ...draft, [key]: value }));

  const toggleWeekday = (weekday) => {
    setSettingsDraft((draft) => {
      const current = Array.isArray(draft[weeklyKey]) ? draft[weeklyKey] : [];
      const next = current.includes(weekday)
        ? current.filter((n) => n !== weekday)
        : [...current, weekday].sort((a, b) => a - b);
      return { ...draft, [weeklyKey]: next };
    });
  };

  const addOffDay = (date, dayScope, reason) => {
    const key = normalize(date);
    if (!key) {
      Alert.alert("Off day", "Pick a date first.");
      return;
    }
    setSettingsDraft((draft) => {
      const current = Array.isArray(draft.offDays) ? draft.offDays : [];
      if (current.some((entry) => entry.date === key && entry.scope === dayScope)) return draft;
      return { ...draft, offDays: [...current, { date: key, scope: dayScope, reason: normalize(reason) }] };
    });
  };

  const removeOffDay = (index) => {
    setSettingsDraft((draft) => {
      const current = Array.isArray(draft.offDays) ? draft.offDays : [];
      return { ...draft, offDays: current.filter((_, i) => i !== index) };
    });
  };

  const scopeLabel = isTeacherPanel ? "Teacher" : "Student";

  return (
    <Card>
      <SectionTitle>Session &amp; Holidays</SectionTitle>
      <Text style={[styles.muted, { marginTop: -2 }]}>
        Configure the academic session window and off days per group.
      </Text>
      <View style={{ marginBottom: 12 }}>
        <Segmented
          options={[
            { value: "student", label: "Students" },
            { value: "teacher", label: "Teachers" },
          ]}
          value={scope}
          onChange={setScope}
        />
      </View>

      {startLocked ? (
        <>
          <View style={{ opacity: 0.55 }} pointerEvents="none">
            <DateField label={`${scopeLabel} Session Start`} value={settingsDraft[startKey]} onChange={() => {}} />
          </View>
          <Text style={styles.lockNote}>Session already started — locked.</Text>
        </>
      ) : (
        <DateField
          label={`${scopeLabel} Session Start`}
          value={settingsDraft[startKey]}
          onChange={(value) => patch(startKey, value)}
        />
      )}

      <DateField
        label={`${scopeLabel} Session End`}
        value={settingsDraft[endKey]}
        onChange={(value) => patch(endKey, value)}
      />

      <Field label="Weekly Off Days">
        <View style={styles.chipWrap}>
          {WEEKDAYS.map((day) => {
            const active = weeklyOff.includes(day.n);
            return (
              <TouchableOpacity
                key={day.n}
                onPress={() => toggleWeekday(day.n)}
                style={[styles.dayChip, active && styles.pillActive]}
              >
                <Text style={[styles.dayChipText, active && styles.pillTextActive]}>{day.label}</Text>
              </TouchableOpacity>
            );
          })}
        </View>
      </Field>

      <Field label={`Declared Off / Holiday Days (${scopeLabel})`}>
        <DateField value={offDate} onChange={setOffDate} placeholder="Holiday date" />
        <TextField value={offReason} onChangeText={setOffReason} placeholder="Reason (optional)" />
        <SmallButton
          icon="add"
          label={`Add ${scopeLabel} Off Day`}
          onPress={() => {
            addOffDay(offDate, scope, offReason);
            setOffDate("");
            setOffReason("");
          }}
        />
      </Field>

      <Field label="Full Closure (both groups)">
        <DateField value={closureDate} onChange={setClosureDate} placeholder="Closure date" />
        <TextField value={closureReason} onChangeText={setClosureReason} placeholder="Reason (optional)" />
        <SmallButton
          icon="add"
          label="Add Full Closure"
          onPress={() => {
            addOffDay(closureDate, "both", closureReason);
            setClosureDate("");
            setClosureReason("");
          }}
        />
      </Field>

      <Field label={`Current Off Days (${scopeLabel} + closures)`}>
        {visibleOffDays.length ? (
          <View style={styles.chipWrap}>
            {visibleOffDays.map((entry) => (
              <View key={`${entry.date}-${entry.scope}-${entry.index}`} style={styles.offChip}>
                <Text style={styles.offChipText}>
                  {entry.date}
                  {entry.scope === "both" ? " · Closure" : ""}
                  {entry.reason ? ` · ${entry.reason}` : ""}
                </Text>
                <TouchableOpacity onPress={() => removeOffDay(entry.index)} hitSlop={8}>
                  <Ionicons name="close" size={14} color={palette.danger || "#DC2626"} />
                </TouchableOpacity>
              </View>
            ))}
          </View>
        ) : (
          <Text style={styles.mutedSmall}>No off days declared yet.</Text>
        )}
      </Field>

      <PrimaryButton icon="calendar-outline" label="Save Session & Holidays" onPress={onSave} loading={saving} />
    </Card>
  );
}

function ClockCard({
  role,
  locationState,
  onCheck,
  onClock,
  saving,
  status,
  statusLoading,
  statusError,
  onRefreshStatus,
  banner,
  timezone,
}) {
  const enabled = Boolean(locationState.point?.inside && !locationState.point?.isMockLocation);
  const clockedIn = Boolean(status?.clockedIn);
  const clockedOut = Boolean(status?.clockedOut);
  const done = clockedIn && clockedOut;

  return (
    <GlassCard style={styles.card}>
      <Text style={styles.cardTitle}>My Attendance</Text>
      <Text style={styles.muted}>{role === "teacher" ? "Teacher" : role === "employee" ? "Employee" : "Clerk"} self-service clock-in and clock-out requires verified GPS.</Text>

      {!!banner?.error && <Banner type="error" message={banner.error} />}
      {!!banner?.success && <Banner type="success" message={banner.success} />}

      {statusError ? (
        <View>
          <Banner type="error" message={statusError} />
          <TouchableOpacity style={styles.secondaryButton} onPress={onRefreshStatus} disabled={statusLoading}>
            <Text style={styles.secondaryButtonText}>{statusLoading ? "Refreshing..." : "Retry attendance status"}</Text>
          </TouchableOpacity>
        </View>
      ) : statusLoading && !status ? (
        <ActivityIndicator color={colors.primary} style={{ marginVertical: 16 }} />
      ) : status?.isOffDay ? (
        <Text style={styles.muted}>Attendance is closed today (holiday / off day).</Text>
      ) : done ? (
        <View style={styles.doneCard}>
          <Ionicons name="checkmark-circle" size={30} color="#16A34A" />
          <Text style={styles.doneTitle}>Done for today</Text>
          <Text style={styles.doneMeta}>
            In: {formatClockTime(status?.clockInAt, timezone)}   •   Out: {formatClockTime(status?.clockOutAt, timezone)}
          </Text>
        </View>
      ) : (
        <>
          <TouchableOpacity style={styles.secondaryButton} onPress={onCheck} disabled={locationState.checking}>
            <Ionicons name="locate-outline" size={20} color={colors.primary} />
            <Text style={styles.secondaryButtonText}>{locationState.checking ? "Checking GPS..." : "Check School Boundary"}</Text>
          </TouchableOpacity>
          {!!locationState.message && (
            <Text style={[styles.statusText, enabled ? { color: "#16A34A" } : { color: "#DC2626" }]}>
              {locationState.message}
              {locationState.point?.distance !== undefined ? ` (${locationState.point.distance}m)` : ""}
            </Text>
          )}
          {clockedIn && (
            <Text style={styles.clockedInHint}>
              Clocked in at {formatClockTime(status?.clockInAt, timezone)}. Clock out when you leave.
            </Text>
          )}
          {clockedIn && !enabled && (
            <Text style={styles.statusText}>
              Check school boundary again to enable clock out.
            </Text>
          )}
          {/* Show ONLY the next valid action: Clock In if not yet in, else Clock Out. */}
          <TouchableOpacity
            activeOpacity={0.85}
            disabled={!enabled || saving || statusLoading}
            onPress={() => onClock(clockedIn ? "clock-out" : "clock-in")}
            style={[{ borderRadius: 16, overflow: "hidden" }, !enabled && styles.disabled]}
          >
            <LinearGradient colors={gradients.primary} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={styles.clockButton}>
              <Text style={styles.clockText}>{clockedIn ? "Clock Out" : "Clock In"}</Text>
            </LinearGradient>
          </TouchableOpacity>
        </>
      )}
    </GlassCard>
  );
}

function RegisterCard(props) {
  const {
    isAdmin,
    isClerk,
    isTeacher,
    date,
    setDate,
    calendarOpen,
    setCalendarOpen,
    className,
    selectedClass,
    setSelectedClass,
    classNames,
    roster,
    draft,
    setDraft,
    overrideToken,
    setOverrideToken,
  } = props;
  // Future dates are never markable — block the forward arrow (and picker) at today.
  const atToday = date >= todayKey();
  return (
    <GlassCard style={styles.card}>
      <Text style={styles.cardTitle}>{isAdmin ? "Global Override Register" : "Student Attendance Register"}</Text>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 8, marginBottom: 10 }}>
        <TouchableOpacity style={styles.iconButton} onPress={() => setDate(addDays(date, -1))}>
          <Ionicons name="chevron-back" size={20} color="#0F172A" />
        </TouchableOpacity>
        <TouchableOpacity style={[styles.inputBox, { flex: 1 }]} onPress={() => setCalendarOpen(true)}>
          <Text style={{ fontWeight: "900", color: "#0F172A", textAlign: "center" }}>{date}</Text>
        </TouchableOpacity>
        <TouchableOpacity
          style={[styles.iconButton, atToday && styles.disabled]}
          disabled={atToday}
          onPress={() => !atToday && setDate(addDays(date, 1))}
        >
          <Ionicons name="chevron-forward" size={20} color="#0F172A" />
        </TouchableOpacity>
      </View>
      {!isTeacher && (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginBottom: 12 }}>
          {classNames.map((name) => (
            <TouchableOpacity
              key={name}
              onPress={() => setSelectedClass(name)}
              style={[styles.pill, selectedClass === name && styles.pillActive, { marginRight: 8 }]}
            >
              <Text style={[styles.pillText, selectedClass === name && styles.pillTextActive]}>{name}</Text>
            </TouchableOpacity>
          ))}
        </ScrollView>
      )}
      {isTeacher && date !== todayKey() && (
        <Input label="Admin override token" value={overrideToken} onChangeText={setOverrideToken} />
      )}
      <Text style={styles.muted}>
        {className || "Select class"} | Roll No, name, and present/absent controls sync with the database.
      </Text>
      {roster.map((student) => (
        <View key={student.entityId} style={styles.studentRow}>
          <View style={styles.rollBadge}>
            <Text style={styles.rollText}>{student.rollNo || "-"}</Text>
          </View>
          <View style={{ flex: 1 }}>
            <Text style={styles.studentName}>{student.displayName}</Text>
            <Text style={styles.mutedSmall}>{student.admissionNumber}</Text>
          </View>
          <AttendanceToggle
            value={draft[student.entityId] || "absent"}
            onChange={(value) => setDraft((current) => ({ ...current, [student.entityId]: value }))}
            readonly={!(isAdmin || isClerk || isTeacher)}
          />
        </View>
      ))}
      {!roster.length && <Text style={styles.emptyText}>No students found for this class and date.</Text>}
      {calendarOpen && (
        <DateModal
          date={date}
          onClose={() => setCalendarOpen(false)}
          onSave={setDate}
          max={todayKey()}
        />
      )}
    </GlassCard>
  );
}

function AttendanceToggle({ value, onChange, readonly }) {
  return (
    <View style={{ flexDirection: "row", gap: 8 }}>
      {[
        ["absent", "A", "#DC2626"],
        ["present", "P", "#16A34A"],
      ].map(([status, label, color]) => {
        const active = value === status;
        return (
          <TouchableOpacity
            key={status}
            disabled={readonly}
            onPress={() => onChange(status)}
            style={[styles.roundToggle, active && { backgroundColor: color, borderColor: color }]}
          >
            <Text style={[styles.roundToggleText, active && { color: "#fff" }]}>{label}</Text>
          </TouchableOpacity>
        );
      })}
    </View>
  );
}

function StudentLedger({ metrics, monthDays, logs }) {
  return (
    <>
      <GlassCard style={styles.card}>
        <Text style={styles.cardTitle}>Read Only Attendance Ledger</Text>
        <View style={styles.metricRow}>
          <Metric label="Working" value={metrics.working} color="#4F46E5" />
          <Metric label="Present" value={metrics.present} color="#16A34A" />
          <Metric label="Absent" value={metrics.absent} color="#DC2626" />
          <Metric label="Percent" value={`${metrics.percentage}%`} color={metrics.percentage >= 75 ? "#16A34A" : "#DC2626"} />
        </View>
      </GlassCard>
      <GlassCard style={styles.card}>
        <Text style={styles.cardTitle}>Current Month Calendar</Text>
        <View style={styles.calendarGrid}>
          {monthDays.map((item) => {
            const color =
              item.status === "present" || item.status === "manual" || item.status === "half-day"
                ? "#16A34A"
                : item.status === "absent"
                  ? "#DC2626"
                  : "#CBD5E1";
            return (
              <View key={item.key} style={[styles.calendarDay, { backgroundColor: color }]}>
                <Text style={{ color: "#fff", fontWeight: "900" }}>{item.day}</Text>
              </View>
            );
          })}
        </View>
      </GlassCard>
      <GlassCard style={styles.card}>
        <Text style={styles.cardTitle}>Historical Log</Text>
        {logs.slice(0, 60).map((log) => (
          <View key={log._id || `${log.entityId}-${log.attendanceDate}`} style={styles.logRow}>
            <Text style={styles.studentName}>{log.attendanceDate}</Text>
            <Text style={{ color: isPresentStatus(log.status) ? "#16A34A" : "#DC2626", fontWeight: "900" }}>
              {log.status}
            </Text>
          </View>
        ))}
        {!logs.length && <Text style={styles.emptyText}>No attendance records found yet.</Text>}
      </GlassCard>
    </>
  );
}

function AccessDenied() {
  return (
    <GlassCard style={styles.card}>
      <Ionicons name="lock-closed-outline" size={36} color="#DC2626" />
      <Text style={styles.cardTitle}>Access denied</Text>
      <Text style={styles.muted}>Only a designated class teacher can mark student attendance.</Text>
    </GlassCard>
  );
}

function DateModal({ date, onClose, onSave, max }) {
  const [value, setValue] = useState(date);
  return (
    <Modal visible transparent animationType="fade" onRequestClose={onClose}>
      <View style={styles.modalOverlay}>
        <GlassCard strong style={styles.modalCard}>
          <Text style={styles.cardTitle}>Select Date</Text>
          <Input label="Date (YYYY-MM-DD)" value={value} onChangeText={setValue} />
          {!!max && (
            <Text style={[styles.mutedSmall, { marginTop: -6, marginBottom: 12 }]}>
              Future dates are not allowed (up to {max}).
            </Text>
          )}
          <TouchableOpacity
            activeOpacity={0.85}
            onPress={() => {
              // Block future dates — clamp anything past today back to the max.
              const next = max && value > max ? max : value;
              if (max && value > max) {
                Alert.alert("Future date", "You cannot mark attendance for a future date.");
              }
              onSave(next);
              onClose();
            }}
            style={{ borderRadius: 16, overflow: "hidden" }}
          >
            <LinearGradient colors={gradients.primary} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={styles.primaryButton}>
              <Text style={styles.primaryButtonText}>Apply Date</Text>
            </LinearGradient>
          </TouchableOpacity>
        </GlassCard>
      </View>
    </Modal>
  );
}

function Input({ label, value, onChangeText, keyboardType }) {
  return (
    <View style={{ flex: 1, marginBottom: 12 }}>
      <Text style={styles.label}>{label}</Text>
      <TextInput
        value={value}
        onChangeText={onChangeText}
        keyboardType={keyboardType || "default"}
        style={styles.inputBox}
        placeholderTextColor="#94A3B8"
      />
    </View>
  );
}

function ToggleRow({ label, active, onPress }) {
  return (
    <TouchableOpacity style={styles.toggleRow} onPress={onPress}>
      <Text style={styles.studentName}>{label}</Text>
      <View style={[styles.switchTrack, active && { backgroundColor: "#16A34A" }]}>
        <View style={[styles.switchThumb, active && { marginLeft: 24 }]} />
      </View>
    </TouchableOpacity>
  );
}

function ActionButton({ label, color, onPress, disabled }) {
  return (
    <TouchableOpacity style={[styles.barButton, { backgroundColor: color }, disabled && styles.disabled]} onPress={onPress} disabled={disabled}>
      <Text style={styles.barButtonText}>{label}</Text>
    </TouchableOpacity>
  );
}

const styles = {
  card: {
    borderRadius: 20,
    padding: 16,
    marginBottom: 14,
  },
  headerButton: {
    width: 42,
    height: 42,
    borderRadius: 14,
    backgroundColor: "rgba(255,255,255,0.7)",
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.8)",
    alignItems: "center",
    justifyContent: "center",
    elevation: 2,
  },
  cardTitle: {
    fontSize: 18,
    fontWeight: "900",
    color: "#0F172A",
    marginBottom: 12,
  },
  metricCard: {
    backgroundColor: glassColors.cardBgSoft,
    borderRadius: 16,
    padding: 14,
    marginBottom: 10,
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.6)",
  },
  metricTitle: {
    fontSize: 14,
    fontWeight: "900",
    color: "#0F172A",
    marginBottom: 10,
  },
  metricRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    gap: 10,
  },
  label: {
    color: "#64748B",
    fontSize: 12,
    fontWeight: "900",
    marginBottom: 6,
  },
  inputBox: {
    minHeight: 46,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.8)",
    backgroundColor: "rgba(255,255,255,0.6)",
    paddingHorizontal: 12,
    justifyContent: "center",
    color: "#0F172A",
    fontWeight: "800",
  },
  pill: {
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.8)",
    backgroundColor: "rgba(255,255,255,0.6)",
  },
  pillActive: {
    backgroundColor: colors.primaryDark,
    borderColor: colors.primaryDark,
  },
  pillText: {
    color: "#475569",
    fontWeight: "900",
  },
  pillTextActive: {
    color: "#fff",
  },
  chipWrap: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 8,
  },
  dayChip: {
    minWidth: 46,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.8)",
    backgroundColor: "rgba(255,255,255,0.6)",
    alignItems: "center",
  },
  dayChipText: {
    color: "#475569",
    fontWeight: "900",
    fontSize: 12,
  },
  offChip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    borderRadius: 12,
    paddingHorizontal: 10,
    paddingVertical: 8,
    backgroundColor: "rgba(99,102,241,0.10)",
    borderWidth: 1,
    borderColor: "rgba(99,102,241,0.20)",
  },
  offChipText: {
    color: "#4F46E5",
    fontWeight: "800",
    fontSize: 12,
  },
  lockNote: {
    color: "#DC2626",
    fontWeight: "800",
    fontSize: 12,
    marginTop: -4,
    marginBottom: 12,
  },
  primaryButton: {
    minHeight: 50,
    borderRadius: 16,
    alignItems: "center",
    justifyContent: "center",
    flexDirection: "row",
    gap: 8,
  },
  primaryButtonText: {
    color: "#fff",
    fontWeight: "900",
  },
  secondaryButton: {
    minHeight: 48,
    borderRadius: 16,
    backgroundColor: "rgba(99,102,241,0.12)",
    alignItems: "center",
    justifyContent: "center",
    flexDirection: "row",
    gap: 8,
    marginVertical: 12,
  },
  secondaryButtonText: {
    color: colors.primary,
    fontWeight: "900",
  },
  clockButton: {
    minHeight: 50,
    borderRadius: 16,
    alignItems: "center",
    justifyContent: "center",
  },
  clockText: {
    color: "#fff",
    fontWeight: "900",
  },
  statusText: {
    fontWeight: "900",
    marginBottom: 12,
  },
  clockedInHint: {
    color: "#16A34A",
    fontWeight: "800",
    marginBottom: 12,
  },
  doneCard: {
    alignItems: "center",
    gap: 6,
    paddingVertical: 18,
    marginTop: 6,
    borderRadius: 16,
    backgroundColor: "rgba(16,185,129,0.10)",
    borderWidth: 1,
    borderColor: "rgba(16,185,129,0.30)",
  },
  doneTitle: {
    color: "#0F172A",
    fontSize: 16,
    fontWeight: "900",
  },
  doneMeta: {
    color: "#16A34A",
    fontWeight: "800",
  },
  disabled: {
    opacity: 0.45,
  },
  iconButton: {
    width: 46,
    height: 46,
    borderRadius: 14,
    backgroundColor: "rgba(99,102,241,0.12)",
    alignItems: "center",
    justifyContent: "center",
  },
  studentRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    paddingVertical: 12,
    borderBottomWidth: 1,
    borderBottomColor: "rgba(148,163,184,0.25)",
  },
  rollBadge: {
    width: 42,
    height: 42,
    borderRadius: 21,
    backgroundColor: "rgba(99,102,241,0.12)",
    alignItems: "center",
    justifyContent: "center",
  },
  rollText: {
    color: colors.primaryDark,
    fontWeight: "900",
  },
  studentName: {
    color: "#0F172A",
    fontWeight: "900",
  },
  muted: {
    color: "#64748B",
    lineHeight: 20,
    marginBottom: 10,
  },
  mutedSmall: {
    color: "#64748B",
    fontSize: 12,
    marginTop: 2,
  },
  roundToggle: {
    width: 42,
    height: 42,
    borderRadius: 21,
    borderWidth: 1,
    borderColor: "#CBD5E1",
    alignItems: "center",
    justifyContent: "center",
  },
  roundToggleText: {
    color: "#64748B",
    fontWeight: "900",
  },
  emptyText: {
    textAlign: "center",
    color: "#94A3B8",
    fontWeight: "900",
    paddingVertical: 24,
  },
  stickyBar: {
    position: "absolute",
    left: 0,
    right: 0,
    bottom: 0,
    flexDirection: "row",
    gap: 10,
    backgroundColor: "rgba(255,255,255,0.85)",
    padding: 14,
    borderTopWidth: 1,
    borderTopColor: "rgba(255,255,255,0.8)",
  },
  barButton: {
    flex: 1,
    minHeight: 48,
    borderRadius: 16,
    alignItems: "center",
    justifyContent: "center",
  },
  barButtonText: {
    color: "#fff",
    fontWeight: "900",
  },
  calendarGrid: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 8,
  },
  calendarDay: {
    width: 38,
    height: 38,
    borderRadius: 19,
    alignItems: "center",
    justifyContent: "center",
  },
  logRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    paddingVertical: 12,
    borderBottomWidth: 1,
    borderBottomColor: "rgba(148,163,184,0.25)",
  },
  toggleRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginBottom: 14,
  },
  switchTrack: {
    width: 52,
    height: 28,
    borderRadius: 14,
    padding: 3,
    backgroundColor: "#CBD5E1",
  },
  switchThumb: {
    width: 22,
    height: 22,
    borderRadius: 11,
    backgroundColor: "#fff",
  },
  modalOverlay: {
    flex: 1,
    backgroundColor: "rgba(15,23,42,0.35)",
    alignItems: "center",
    justifyContent: "center",
    padding: 20,
  },
  modalCard: {
    width: "100%",
    borderRadius: 22,
    padding: 18,
  },
};
