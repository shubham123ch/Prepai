import { useCallback, useEffect, useState } from "react";
import { Pressable, Text, View } from "react-native";
import type { DashboardSummary, Exam } from "@prepai/shared-types";
import { prepAiClient } from "../lib/api";
import type { MobileAuthSession } from "../lib/firebase";
import { COLORS, sharedStyles } from "../theme";

interface Props {
  session: MobileAuthSession | null;
  onNavigateProfile: () => void;
  onNavigateVoice: () => void;
}

export function DashboardScreen({ session, onNavigateProfile, onNavigateVoice }: Props) {
  const [apiOnline, setApiOnline] = useState<boolean | null>(null);
  const [exams, setExams] = useState<Exam[]>([]);
  const [summary, setSummary] = useState<DashboardSummary | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setError(null);
    try {
      const [health, examList] = await Promise.all([
        prepAiClient.getHealth(),
        prepAiClient.listExams(),
      ]);
      setApiOnline(health.status === "ok");
      setExams(examList);
      if (session) {
        const dash = await prepAiClient.getDashboard();
        setSummary(dash);
      } else {
        setSummary(null);
      }
    } catch (err) {
      setApiOnline(false);
      setError(err instanceof Error ? err.message : "Failed to reach PrepAI API");
    }
  }, [session]);

  useEffect(() => {
    void load();
  }, [load]);

  return (
    <View style={{ gap: 14 }}>
      <View style={sharedStyles.card}>
        <View style={[sharedStyles.row, { justifyContent: "space-between" }]}>
          <Text style={sharedStyles.cardTitle}>Backend Connection</Text>
          <Text
            style={{
              fontSize: 12,
              fontWeight: "600",
              color: apiOnline ? COLORS.success : COLORS.warning,
            }}
          >
            {apiOnline === null ? "Checking..." : apiOnline ? "Online" : "Offline"}
          </Text>
        </View>
        <Text style={sharedStyles.body}>
          {session
            ? `Signed in as ${session.displayName} (${session.email}).`
            : "Sign in on the Profile tab to sync your syllabus, quizzes, and voice sessions."}
        </Text>
        {!session && (
          <Pressable style={sharedStyles.button} onPress={onNavigateProfile}>
            <Text style={sharedStyles.buttonText}>Sign In / Register</Text>
          </Pressable>
        )}
      </View>

      {error && <Text style={sharedStyles.errorText}>{error}</Text>}

      {summary && (
        <View style={sharedStyles.card}>
          <Text style={sharedStyles.cardTitle}>Study Overview</Text>
          <Text style={sharedStyles.body}>
            Target Exam: {summary.selectedExamName ?? "Not selected yet"}
          </Text>
          <Text style={sharedStyles.body}>
            Syllabus: {summary.selectedSyllabusName ?? "Upload a syllabus to begin"}
          </Text>
          <Text style={sharedStyles.body}>
            Overall Completion:{" "}
            {summary.overallCompletionPercent !== null
              ? `${summary.overallCompletionPercent}%`
              : "—"}
          </Text>
          <Text style={sharedStyles.muted}>{summary.phaseNote}</Text>
        </View>
      )}

      <View style={sharedStyles.card}>
        <Text style={sharedStyles.cardTitle}>Exam Catalog ({exams.length})</Text>
        {exams.length === 0 ? (
          <Text style={sharedStyles.muted}>No exams loaded yet.</Text>
        ) : (
          exams.slice(0, 5).map((exam) => (
            <View key={exam.id} style={sharedStyles.subtleCard}>
              <Text style={{ fontSize: 13.5, fontWeight: "600", color: COLORS.ink }}>
                {exam.name}
              </Text>
              <Text style={sharedStyles.muted}>
                {exam.category} · {exam.durationMinutes} min · {exam.totalMarks} marks
              </Text>
            </View>
          ))
        )}
      </View>

      <Pressable style={sharedStyles.secondaryButton} onPress={onNavigateVoice}>
        <Text style={sharedStyles.secondaryButtonText}>Open Bilingual Voice Tutor</Text>
      </Pressable>
    </View>
  );
}
