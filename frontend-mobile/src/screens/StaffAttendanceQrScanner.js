import React, { useEffect, useRef } from "react";
import { Alert, Linking, Modal, Text, TouchableOpacity, View } from "react-native";
import { CameraView, useCameraPermissions } from "expo-camera";
import { Ionicons } from "@expo/vector-icons";

const VERIFY_PATH = "/staff-attendance/verify";
const EXPECTED_WEB_ORIGIN =
  process.env.EXPO_PUBLIC_WEB_URL || "https://www.mghub.marigoldschoolbehror.com";

export default function StaffAttendanceQrScanner({ visible, onClose }) {
  const [permission, requestPermission] = useCameraPermissions();
  const handledScan = useRef(false);

  useEffect(() => {
    if (visible) {
      handledScan.current = false;
      if (!permission?.granted) requestPermission();
    }
  }, [permission?.granted, requestPermission, visible]);

  const handleScan = async ({ data }) => {
    if (handledScan.current) return;
    handledScan.current = true;
    try {
      const scanned = new URL(data);
      const expected = new URL(EXPECTED_WEB_ORIGIN);
      if (
        scanned.origin !== expected.origin ||
        scanned.pathname !== VERIFY_PATH ||
        !/^[\w-]{43}$/.test(scanned.hash.slice(1))
      ) {
        throw new Error("This QR is not a valid MGPS staff attendance code.");
      }
      onClose();
      await Linking.openURL(scanned.toString());
    } catch (error) {
      handledScan.current = false;
      Alert.alert("Invalid attendance QR", error.message || "Could not open this attendance code.");
    }
  };

  return (
    <Modal visible={visible} animationType="slide" onRequestClose={onClose}>
      <View style={{ flex: 1, backgroundColor: "#0f172a", padding: 20, justifyContent: "center" }}>
        <TouchableOpacity
          accessibilityRole="button"
          accessibilityLabel="Close QR scanner"
          onPress={onClose}
          style={{ position: "absolute", top: 56, right: 20, zIndex: 2, padding: 10 }}
        >
          <Ionicons name="close" size={28} color="#fff" />
        </TouchableOpacity>
        <Text style={{ color: "#fff", fontSize: 22, fontWeight: "900", textAlign: "center", marginBottom: 8 }}>
          Scan attendance QR
        </Text>
        <Text style={{ color: "#cbd5e1", fontSize: 13, textAlign: "center", marginBottom: 22 }}>
          Scan the QR shown by the office. Face verification opens in your web browser.
        </Text>
        {!permission?.granted ? (
          <View style={{ alignItems: "center", gap: 12 }}>
            <Text style={{ color: "#fff", textAlign: "center" }}>
              Camera permission is required to scan the attendance QR.
            </Text>
            <TouchableOpacity onPress={requestPermission} style={{ backgroundColor: "#4f46e5", borderRadius: 12, padding: 13 }}>
              <Text style={{ color: "#fff", fontWeight: "800" }}>Allow camera</Text>
            </TouchableOpacity>
          </View>
        ) : (
          <View style={{ overflow: "hidden", borderRadius: 22 }}>
            <CameraView
              style={{ width: "100%", height: 420 }}
              facing="back"
              barcodeScannerSettings={{ barcodeTypes: ["qr"] }}
              onBarcodeScanned={handleScan}
            />
          </View>
        )}
      </View>
    </Modal>
  );
}
