import { useCallback, useEffect, useState } from "react";
import { Pressable, Text, View } from "react-native";
import type { QuizAttemptDetail, QuizDetailResponse, QuizSummary } from "@prepai/shared-types";
import { prepAiClient } from "../lib/api";
import type { MobileAuthSession } from "../lib/firebase";
import { COLORS, sharedStyles } from "../theme";

export function QuizScreen({ session }: { session: MobileAuthSession | null }) {
  const [quizzes, setQuizzes] = useState<QuizSummary[]>([]);
  const [activeQuiz, setActiveQuiz] = useState<QuizDetailResponse | null>(null);
  const [answers, setAnswers] = useState<Record<string, string | string[]>>({});
  const [result, setResult] = useState<QuizAttemptDetail | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    if (!session) return;
    setError(null);
    try {
      const list = await prepAiClient.listQuizzes();
      setQuizzes(list);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load quizzes");
    }
  }, [session]);

  useEffect(() => {
    void load();
  }, [load]);

  const startQuiz = async (quizId: string) => {
    setBusy(true);
    setError(null);
    setResult(null);
    setAnswers({});
    try {
      const detail = await prepAiClient.getQuiz(quizId);
      setActiveQuiz(detail);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to open quiz");
    } finally {
      setBusy(false);
    }
  };

  const submit = async () => {
    if (!activeQuiz) return;
    setBusy(true);
    setError(null);
    try {
      const graded = await prepAiClient.submitQuiz(activeQuiz.id, {
        answers,
        timeSpentSeconds: 60,
        autoSubmitted: false,
      });
      setResult(graded);
      setActiveQuiz(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to submit quiz");
    } finally {
      setBusy(false);
    }
  };

  if (!session) {
    return (
      <View style={sharedStyles.card}>
        <Text style={sharedStyles.cardTitle}>Sign in required</Text>
        <Text style={sharedStyles.body}>
          Sign in on the Profile tab to attempt practice quizzes and timed mock tests.
        </Text>
      </View>
    );
  }

  return (
    <View style={{ gap: 14 }}>
      {error && <Text style={sharedStyles.errorText}>{error}</Text>}

      {result && (
        <View style={sharedStyles.card}>
          <Text style={sharedStyles.cardTitle}>Result: {result.quizTitle}</Text>
          <Text style={{ fontSize: 20, fontWeight: "700", color: COLORS.accent }}>
            {result.totalScore} / {result.maxScore} ({result.accuracyPercent}%)
          </Text>
          <Text style={sharedStyles.muted}>
            Correct: {result.correctCount} · Wrong: {result.incorrectCount} · Unanswered:{" "}
            {result.unattemptedCount}
          </Text>
          <Pressable style={sharedStyles.secondaryButton} onPress={() => setResult(null)}>
            <Text style={sharedStyles.secondaryButtonText}>Back to Quiz List</Text>
          </Pressable>
        </View>
      )}

      {activeQuiz ? (
        <View style={{ gap: 12 }}>
          <View style={sharedStyles.card}>
            <Text style={sharedStyles.cardTitle}>{activeQuiz.title}</Text>
            <Text style={sharedStyles.muted}>
              {activeQuiz.questionCount} questions · {activeQuiz.difficulty}
              {activeQuiz.negativeMarkingEnabled ? ` · -${activeQuiz.negativeMarks} negative` : ""}
            </Text>
          </View>
          {activeQuiz.questions.map((q, idx) => (
            <View key={q.id} style={sharedStyles.card}>
              <Text style={sharedStyles.cardTitle}>
                Q{idx + 1}. {q.questionText}
              </Text>
              {q.options.map((opt, optIdx) => {
                const chosen = answers[q.id] === opt;
                return (
                  <Pressable
                    key={optIdx}
                    onPress={() => setAnswers((prev) => ({ ...prev, [q.id]: opt }))}
                    style={[sharedStyles.chip, chosen && sharedStyles.chipActive]}
                  >
                    <Text style={[sharedStyles.chipText, chosen && sharedStyles.chipTextActive]}>
                      {String.fromCharCode(65 + optIdx)}. {opt}
                    </Text>
                  </Pressable>
                );
              })}
            </View>
          ))}
          <Pressable
            disabled={busy}
            style={[sharedStyles.button, busy && sharedStyles.buttonDisabled]}
            onPress={() => void submit()}
          >
            <Text style={sharedStyles.buttonText}>{busy ? "Submitting..." : "Submit Quiz"}</Text>
          </Pressable>
        </View>
      ) : (
        <View style={sharedStyles.card}>
          <View style={[sharedStyles.row, { justifyContent: "space-between" }]}>
            <Text style={sharedStyles.cardTitle}>Available Quizzes ({quizzes.length})</Text>
            <Pressable onPress={() => void load()}>
              <Text style={{ fontSize: 12.5, fontWeight: "600", color: COLORS.accent }}>Refresh</Text>
            </Pressable>
          </View>
          {quizzes.length === 0 ? (
            <Text style={sharedStyles.body}>
              No quizzes created yet. Generate a quiz from your syllabus on Web or API to attempt
              it here.
            </Text>
          ) : (
            quizzes.map((q) => (
              <Pressable
                key={q.id}
                style={sharedStyles.subtleCard}
                onPress={() => void startQuiz(q.id)}
              >
                <Text style={{ fontSize: 13.5, fontWeight: "600", color: COLORS.ink }}>
                  {q.title}
                </Text>
                <Text style={sharedStyles.muted}>
                  {q.questionCount} Qs · {q.mode} · {q.difficulty}
                </Text>
              </Pressable>
            ))
          )}
        </View>
      )}
    </View>
  );
}
