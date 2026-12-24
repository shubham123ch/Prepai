import { useCallback, useEffect, useState } from "react";
import { Pressable, Text, View } from "react-native";
import type { SyllabusSummary, SyllabusTopicsResponse } from "@prepai/shared-types";
import { prepAiClient } from "../lib/api";
import type { MobileAuthSession } from "../lib/firebase";
import { COLORS, sharedStyles } from "../theme";

export function SyllabusScreen({ session }: { session: MobileAuthSession | null }) {
  const [syllabuses, setSyllabuses] = useState<SyllabusSummary[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [tree, setTree] = useState<SyllabusTopicsResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadList = useCallback(async () => {
    if (!session) {
      setSyllabuses([]);
      setTree(null);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const items = await prepAiClient.listSyllabuses();
      setSyllabuses(items);
      if (items.length > 0 && !selectedId) {
        setSelectedId(items[0].id);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load syllabuses");
    } finally {
      setLoading(false);
    }
  }, [session, selectedId]);

  useEffect(() => {
    void loadList();
  }, [loadList]);

  useEffect(() => {
    if (!session || !selectedId) return;
    let active = true;
    prepAiClient
      .getSyllabusTopics(selectedId)
      .then((res) => {
        if (active) setTree(res);
      })
      .catch((err) => {
        if (active) setError(err instanceof Error ? err.message : "Failed to load topics");
      });
    return () => {
      active = false;
    };
  }, [session, selectedId]);

  if (!session) {
    return (
      <View style={sharedStyles.card}>
        <Text style={sharedStyles.cardTitle}>Sign in required</Text>
        <Text style={sharedStyles.body}>
          Sign in on the Profile tab to view your uploaded syllabuses and track topic completion.
        </Text>
      </View>
    );
  }

  return (
    <View style={{ gap: 14 }}>
      <View style={sharedStyles.card}>
        <View style={[sharedStyles.row, { justifyContent: "space-between" }]}>
          <Text style={sharedStyles.cardTitle}>Your Syllabuses ({syllabuses.length})</Text>
          <Pressable onPress={() => void loadList()}>
            <Text style={{ fontSize: 12.5, fontWeight: "600", color: COLORS.accent }}>Refresh</Text>
          </Pressable>
        </View>
        {loading && <Text style={sharedStyles.muted}>Loading...</Text>}
        {error && <Text style={sharedStyles.errorText}>{error}</Text>}
        {syllabuses.length === 0 && !loading ? (
          <Text style={sharedStyles.body}>
            No syllabuses uploaded yet. Upload PDF, DOCX, PPTX, or TXT syllabuses on the Web app
            and they will sync here automatically.
          </Text>
        ) : (
          <View style={sharedStyles.row}>
            {syllabuses.map((s) => (
              <Pressable
                key={s.id}
                onPress={() => setSelectedId(s.id)}
                style={[sharedStyles.chip, selectedId === s.id && sharedStyles.chipActive]}
              >
                <Text
                  style={[
                    sharedStyles.chipText,
                    selectedId === s.id && sharedStyles.chipTextActive,
                  ]}
                >
                  {s.title} (v{s.version})
                </Text>
              </Pressable>
            ))}
          </View>
        )}
      </View>

      {tree && (
        <View style={sharedStyles.card}>
          <Text style={sharedStyles.cardTitle}>{tree.syllabus.title}</Text>
          <Text style={sharedStyles.muted}>
            {tree.syllabus.subjectCount} subjects · {tree.syllabus.topicCount} topics
          </Text>
          {tree.subjects.map((subj) => (
            <View key={subj.id} style={sharedStyles.subtleCard}>
              <Text style={{ fontSize: 13.5, fontWeight: "600", color: COLORS.ink }}>
                {subj.name}
              </Text>
              {subj.chapters.map((chap) => (
                <View key={chap.id} style={{ marginTop: 4, gap: 2 }}>
                  <Text style={{ fontSize: 12.5, fontWeight: "500", color: COLORS.inkSecondary }}>
                    {chap.title}
                  </Text>
                  {chap.topics.map((topic) => (
                    <Text key={topic.id} style={sharedStyles.muted}>
                      • {topic.title} ({topic.completionPercent}%)
                    </Text>
                  ))}
                </View>
              ))}
            </View>
          ))}
        </View>
      )}
    </View>
  );
}
