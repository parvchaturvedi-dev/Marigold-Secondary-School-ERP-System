import React from "react";
import { Text, TouchableOpacity, View } from "react-native";
import { useAuth } from "../auth/AuthContext";
import { useTheme } from "../theme/ThemeContext";

export default function MaintenanceScreen() {
  const { logout } = useAuth();
  const { palette } = useTheme();

  return (
    <View
      style={{
        flex: 1,
        alignItems: "center",
        justifyContent: "center",
        padding: 28,
        backgroundColor: palette.bg,
      }}
    >
      <Text style={{ fontSize: 44, marginBottom: 16 }}>🛠</Text>
      <Text style={{ color: palette.ink, fontSize: 24, fontWeight: "900", textAlign: "center" }}>
        Maintenance in progress
      </Text>
      <Text
        style={{
          color: palette.inkSoft,
          fontSize: 15,
          fontWeight: "600",
          lineHeight: 23,
          marginTop: 12,
          maxWidth: 360,
          textAlign: "center",
        }}
      >
        The teacher, clerk, and student portals are temporarily unavailable. Please try again later.
      </Text>
      <TouchableOpacity
        activeOpacity={0.8}
        onPress={logout}
        style={{
          marginTop: 28,
          borderRadius: 14,
          backgroundColor: palette.accent,
          paddingHorizontal: 22,
          paddingVertical: 13,
        }}
      >
        <Text style={{ color: "#fff", fontWeight: "800" }}>Sign out</Text>
      </TouchableOpacity>
    </View>
  );
}
