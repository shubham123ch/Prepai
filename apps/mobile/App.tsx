import { StatusBar } from "expo-status-bar";
import { useState } from "react";
import { Pressable, SafeAreaView, ScrollView, StyleSheet, Text, View } from "react-native";
import type { MobileAuthSession } from "./src/lib/firebase";
import { DashboardScreen } from "./src/screens/DashboardScreen";
import { ProfileScreen } from "./src/screens/ProfileScreen";
import { QuizScreen } from "./src/screens/QuizScreen";
import { SyllabusScreen } from "./src/screens/SyllabusScreen";
import { VoiceScreen } from "./src/screens/VoiceScreen";
import { COLORS, sharedStyles } from "./src/theme";

type TabKey = "dashboard" | "syllabus" | "voice" | "quizzes" | "profile";

const TABS: Array<{ key: TabKey; label: string; note: string }> = [
  {
    key: "dashboard",
    label: "Dashboard",
    note: "Synced overview of your target exam, syllabus progress, and exam catalog.",
  },
  {
    key: "syllabus",
    label: "Syllabus",
    note: "Browse extracted subjects, chapters, and topic completion.",
  },
  {
    key: "voice",
    label: "Voice",
    note: "Real-time bilingual voice tutoring in English, Hindi, and Hinglish.",
  },
  {
    key: "quizzes",
    label: "Quizzes",
    note: "Topic drills and timed mock tests with negative marking.",
  },
  {
    key: "profile",
    label: "Profile",
    note: "Firebase Authentication, language mode, and data deletion controls.",
  },
];

export default function App() {
  const [activeTab, setActiveTab] = useState<TabKey>("dashboard");
  const [session, setSession] = useState<MobileAuthSession | null>(null);

  const current = TABS.find((t) => t.key === activeTab) ?? TABS[0];

  return (
    <SafeAreaView style={styles.root}>
      <StatusBar style="dark" />
      <View style={styles.header}>
        <Text style={styles.brand}>PrepAI</Text>
        <Text style={styles.badge}>Phase 8 · Mobile</Text>
      </View>

      <ScrollView contentContainerStyle={styles.content}>
        <Text style={sharedStyles.heading}>{current.label}</Text>
        <Text style={sharedStyles.subtitle}>{current.note}</Text>

        {activeTab === "dashboard" && (
          <DashboardScreen
            session={session}
            onNavigateProfile={() => setActiveTab("profile")}
            onNavigateVoice={() => setActiveTab("voice")}
          />
        )}
        {activeTab === "syllabus" && <SyllabusScreen session={session} />}
        {activeTab === "voice" && <VoiceScreen session={session} />}
        {activeTab === "quizzes" && <QuizScreen session={session} />}
        {activeTab === "profile" && (
          <ProfileScreen session={session} onSessionChange={setSession} />
        )}
      </ScrollView>

      <View style={styles.tabBar}>
        {TABS.map((tab) => (
          <Pressable
            key={tab.key}
            onPress={() => setActiveTab(tab.key)}
            style={styles.tabButton}
          >
            <Text style={[styles.tabLabel, activeTab === tab.key && styles.tabLabelActive]}>
              {tab.label}
            </Text>
          </Pressable>
        ))}
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: COLORS.canvas },
  header: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 20,
    paddingVertical: 14,
    backgroundColor: COLORS.surface,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.border,
  },
  brand: { fontSize: 18, fontWeight: "700", color: COLORS.accent },
  badge: { fontSize: 11, fontWeight: "600", color: COLORS.inkSecondary },
  content: { padding: 20, gap: 14, paddingBottom: 32 },
  tabBar: {
    flexDirection: "row",
    justifyContent: "space-around",
    backgroundColor: COLORS.surface,
    borderTopWidth: 1,
    borderTopColor: COLORS.border,
    paddingVertical: 12,
  },
  tabButton: { paddingHorizontal: 8, paddingVertical: 4 },
  tabLabel: { fontSize: 12, fontWeight: "500", color: COLORS.inkMuted },
  tabLabelActive: { color: COLORS.accent, fontWeight: "700" },
});
