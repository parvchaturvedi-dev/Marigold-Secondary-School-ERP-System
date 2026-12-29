import React, { useEffect, useRef, useState } from "react";
import {
  ActivityIndicator,
  Modal,
  SafeAreaView,
  Text,
  TouchableOpacity,
  View,
} from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { CameraView, useCameraPermissions } from "expo-camera";
import { WebView } from "react-native-webview";
import { apiRequest } from "../api/apiClient";

const WEB_APP_ORIGIN = String(
  process.env.EXPO_PUBLIC_WEB_URL || "https://www.mghub.marigoldschoolbehror.com"
).replace(/\/+$/, "");

export default function FaceRegistrationQrScanner({ visible, onClose, onCompleted }) {
  const [permission, requestPermission] = useCameraPermissions();
  const [challenge, setChallenge] = useState(null);
  const [remainingSeconds, setRemainingSeconds] = useState(0);
  const [isChecking, setIsChecking] = useState(false);
  const [isWebViewOpen, setIsWebViewOpen] = useState(false);
  const [resultMessage, setResultMessage] = useState("");
  const [webViewLoading, setWebViewLoading] = useState(false);
  const [error, setError] = useState("");
  const scanLockRef = useRef(false);

  const resetScanner = () => {
    setChallenge(null);
    setRemainingSeconds(0);
    setIsChecking(false);
    setIsWebViewOpen(false);
    setWebViewLoading(false);
    setError("");
    scanLockRef.current = false;
  };
  const handleClose = () => {
    resetScanner();
    onClose();
  };

  useEffect(() => {
    if (visible && permission && !permission.granted && permission.canAskAgain) {
      requestPermission();
    }
  }, [permission, requestPermission, visible]);

  useEffect(() => {
    if (!challenge?.expiresAt) return undefined;
    const updateRemaining = () => {
      setRemainingSeconds(
        Math.max(0, Math.ceil((new Date(challenge.expiresAt).getTime() - Date.now()) / 1000))
      );
    };
    updateRemaining();
    const timer = setInterval(updateRemaining, 1000);
    return () => clearInterval(timer);
  }, [challenge]);

  const handleScan = async ({ data }) => {
    if (scanLockRef.current || isChecking || challenge) return;
    const raw = String(data || "");
    const registrationMatch = raw.match(/^MGPS-FACE-REGISTRATION:([\w-]{43})$/);
    let attendanceMatch = null;
    try {
      const scannedUrl = new URL(raw);
      if (scannedUrl.pathname === "/staff-attendance/verify") attendanceMatch = scannedUrl.hash.slice(1).match(/^([\w-]{43})$/);
    } catch {}
    const match = registrationMatch || attendanceMatch;
    if (!match) {
      setError("This QR is not a staff face or attendance QR.");
      return;
    }
    scanLockRef.current = true;
    setIsChecking(true);
    setError("");
    try {
      const flow = attendanceMatch ? "attendance" : "face-registration";
      const result = await apiRequest(flow === "attendance" ? "/public/staff-attendance/preview" : "/public/staff-attendance/face-registration/preview", {
        method: "POST",
        body: JSON.stringify({ token: match[1] }),
      });
      setChallenge({ ...result, token: match[1], flow });
    } catch (scanError) {
      setError(scanError.message || "This face-registration QR could not be verified.");
      scanLockRef.current = false;
    } finally {
      setIsChecking(false);
    }
  };

  const faceRegistrationUrl = challenge
    ? challenge.flow === "attendance"
      ? `${WEB_APP_ORIGIN}/staff-attendance/verify?native=1#${encodeURIComponent(challenge.token)}`
      : `${WEB_APP_ORIGIN}/staff-face-registration?autoStart=1#${encodeURIComponent(challenge.token)}`
    : "";
  const trustedOrigin = (() => {
    try {
      return new URL(WEB_APP_ORIGIN).origin;
    } catch {
      return "";
    }
  })();

  const handleWebMessage = (event) => {
    try {
      const message = JSON.parse(event.nativeEvent.data);
      if (message.type === "face-registration-complete") {
        resetScanner();
        onCompleted?.(challenge?.displayName || "");
      }
      if (message.type === "staff-attendance-complete") setResultMessage(message.message || "Verified");
    } catch (messageError) {
      console.warn("Could not read the face-registration result:", messageError?.message || messageError);
    }
  };

  return (
    <Modal visible={visible} animationType="slide" onRequestClose={handleClose}>
      <SafeAreaView style={{ flex: 1, backgroundColor: "#0F172A" }}>
        <View style={{ padding: 18, flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}>
          <View style={{ flex: 1, paddingRight: 12 }}>
            <Text style={{ color: "#FFFFFF", fontSize: 18, fontWeight: "900" }}>
              {isWebViewOpen ? (challenge?.flow === "attendance" ? "Staff attendance" : "Face registration") : challenge ? "Confirm staff identity" : "Scan staff QR"}
            </Text>
            <Text style={{ color: "#CBD5E1", fontSize: 12, marginTop: 4 }}>
              {isWebViewOpen
                  ? "The face camera runs inside the app."
                : challenge
                  ? "Check that the QR is for the correct staff member."
                  : "Scan the QR shown on the office screen."}
            </Text>
          </View>
          <TouchableOpacity onPress={handleClose} accessibilityLabel="Close face registration" style={styles.closeButton}>
            <Ionicons name="close" size={22} color="#0F172A" />
          </TouchableOpacity>
        </View>

        {isWebViewOpen && challenge ? (
          <View style={{ flex: 1, backgroundColor: "#F8FAFC" }}>
            {webViewLoading && (
              <View style={styles.webLoading}>
                <ActivityIndicator size="large" color="#4F46E5" />
                <Text style={styles.helpText}>Loading secure face scan...</Text>
              </View>
            )}
            <WebView
              source={{ uri: faceRegistrationUrl }}
              originWhitelist={["https://*"]}
              javaScriptEnabled
              domStorageEnabled
              allowsInlineMediaPlayback
              mediaCapturePermissionGrantType="grant"
              onLoadStart={() => setWebViewLoading(true)}
              onLoadEnd={() => setWebViewLoading(false)}
              onMessage={handleWebMessage}
              onShouldStartLoadWithRequest={(request) => {
                if (request.url === "about:blank") return true;
                try {
                  return new URL(request.url).origin === trustedOrigin;
                } catch {
                  return false;
                }
              }}
              onError={(event) => {
                setError(event.nativeEvent.description || "Could not open the in-app face scanner.");
                setWebViewLoading(false);
              }}
              style={{ flex: 1, backgroundColor: "#F8FAFC" }}
            />
            {error ? <Text style={styles.webError}>{error}</Text> : null}
          </View>
        ) : challenge ? (
          <View style={styles.identityCard}>
            <View style={styles.identityIcon}>
              <Ionicons name="person-circle-outline" size={42} color="#4F46E5" />
            </View>
            <Text style={styles.eyebrow}>{challenge.flow === "attendance" ? "Verify attendance for" : "Staff member"}</Text>
            <Text style={styles.staffName}>{challenge.displayName}</Text>
            <Text style={styles.staffRole}>{String(challenge.role || "staff").toUpperCase()}</Text>
            <Text style={[styles.expiry, remainingSeconds <= 10 && { color: "#BE123C" }]}>
              {remainingSeconds > 0 ? `QR expires in ${remainingSeconds}s` : "QR expired. Scan a new code."}
            </Text>
            <Text style={styles.helpText}>
              {challenge.flow === "attendance" ? `${String(challenge.role || "staff").toUpperCase()} · ${challenge.action === "clock-out" ? "Clock out" : "Clock in"}` : "Check the staff details. Move forward to open the camera inside the app."}
            </Text>
            {error ? <Text style={styles.errorText}>{error}</Text> : null}
            <TouchableOpacity
              disabled={remainingSeconds < 20}
              onPress={() => {
                setError("");
                setIsWebViewOpen(true);
                setWebViewLoading(true);
              }}
              style={[styles.primaryButton, remainingSeconds < 20 && styles.disabledButton]}
            >
              <Ionicons name="scan-outline" size={19} color="#FFFFFF" />
              <Text style={styles.primaryButtonText}>Move forward</Text>
            </TouchableOpacity>
            {resultMessage ? <Text style={styles.resultText}>{resultMessage}</Text> : null}
            <TouchableOpacity
              onPress={() => {
                setChallenge(null);
                setError("");
                scanLockRef.current = false;
              }}
              style={styles.secondaryButton}
            >
              <Text style={styles.secondaryButtonText}>Scan another QR</Text>
            </TouchableOpacity>
          </View>
        ) : permission?.granted ? (
          <View style={{ flex: 1, paddingHorizontal: 18, paddingBottom: 24 }}>
            <View style={{ flex: 1, overflow: "hidden", borderRadius: 24, backgroundColor: "#020617" }}>
              <CameraView
                style={{ flex: 1 }}
                active={visible}
                facing="back"
                barcodeScannerSettings={{ barcodeTypes: ["qr"] }}
                onBarcodeScanned={isChecking || error ? undefined : handleScan}
              />
              {isChecking && (
                <View style={styles.scanLoading}>
                  <ActivityIndicator size="large" color="#FFFFFF" />
                  <Text style={styles.scanLoadingText}>Validating QR...</Text>
                </View>
              )}
            </View>
            {error ? <Text style={styles.errorText}>{error}</Text> : null}
            {error ? (
              <TouchableOpacity onPress={() => setError("")} style={styles.retryButton}>
                <Text style={styles.secondaryButtonText}>Try scanning again</Text>
              </TouchableOpacity>
            ) : null}
            <Text style={styles.scannerHint}>Hold the QR inside the camera frame.</Text>
          </View>
        ) : (
          <View style={styles.permissionCard}>
            <Ionicons name="camera-outline" size={44} color="#A5B4FC" />
            <Text style={styles.staffName}>Camera permission required</Text>
            <Text style={styles.helpText}>
              Allow camera access to scan the short-lived staff registration QR.
            </Text>
            <TouchableOpacity onPress={requestPermission} style={styles.primaryButton}>
              <Text style={styles.primaryButtonText}>Allow camera</Text>
            </TouchableOpacity>
            {error ? <Text style={styles.errorText}>{error}</Text> : null}
          </View>
        )}
      </SafeAreaView>
    </Modal>
  );
}

const styles = {
  closeButton: {
    width: 42,
    height: 42,
    borderRadius: 14,
    backgroundColor: "#FFFFFF",
    alignItems: "center",
    justifyContent: "center",
  },
  identityCard: {
    margin: 18,
    marginTop: 32,
    padding: 24,
    borderRadius: 24,
    backgroundColor: "#FFFFFF",
    alignItems: "center",
  },
  identityIcon: {
    width: 72,
    height: 72,
    borderRadius: 24,
    backgroundColor: "#EEF2FF",
    alignItems: "center",
    justifyContent: "center",
    marginBottom: 18,
  },
  eyebrow: { color: "#64748B", fontSize: 11, fontWeight: "800", textTransform: "uppercase" },
  staffName: { color: "#0F172A", fontSize: 22, fontWeight: "900", textAlign: "center", marginTop: 8 },
  staffRole: { color: "#4F46E5", fontSize: 11, fontWeight: "900", marginTop: 5 },
  expiry: { color: "#4338CA", fontWeight: "900", marginTop: 20 },
  helpText: { color: "#64748B", fontSize: 12, lineHeight: 18, textAlign: "center", marginTop: 14 },
  errorText: {
    color: "#BE123C",
    backgroundColor: "#FFF1F2",
    borderRadius: 12,
    padding: 10,
    fontSize: 12,
    fontWeight: "700",
    marginTop: 12,
    textAlign: "center",
  },
  primaryButton: {
    minHeight: 48,
    alignSelf: "stretch",
    borderRadius: 14,
    backgroundColor: "#4F46E5",
    alignItems: "center",
    justifyContent: "center",
    flexDirection: "row",
    gap: 8,
    marginTop: 20,
  },
  disabledButton: { opacity: 0.45 },
  primaryButtonText: { color: "#FFFFFF", fontSize: 13, fontWeight: "900" },
  secondaryButton: { minHeight: 44, justifyContent: "center", paddingHorizontal: 16 },
  secondaryButtonText: { color: "#475569", fontWeight: "800", fontSize: 12 },
  scannerHint: { color: "#CBD5E1", fontSize: 12, fontWeight: "700", textAlign: "center", paddingTop: 16 },
  scanLoading: {
    position: "absolute",
    left: 0,
    right: 0,
    top: 0,
    bottom: 0,
    backgroundColor: "rgba(15,23,42,0.65)",
    alignItems: "center",
    justifyContent: "center",
  },
  scanLoadingText: { color: "#FFFFFF", fontWeight: "900", marginTop: 12 },
  retryButton: { alignSelf: "center", minHeight: 40, justifyContent: "center", paddingHorizontal: 12 },
  permissionCard: { margin: 20, marginTop: 50, padding: 24, alignItems: "center", backgroundColor: "#FFFFFF", borderRadius: 24 },
  webLoading: { position: "absolute", zIndex: 1, top: 0, bottom: 0, left: 0, right: 0, alignItems: "center", justifyContent: "center", backgroundColor: "#F8FAFC" },
  webError: { color: "#BE123C", padding: 12, fontSize: 12, fontWeight: "700", textAlign: "center" },
  resultText: { color: "#047857", fontSize: 16, fontWeight: "900", textAlign: "center", marginTop: 14 },
};
