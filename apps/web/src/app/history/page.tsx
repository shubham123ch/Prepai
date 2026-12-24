"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { History, LogIn, MessageSquare, Mic, Search, Trash2 } from "lucide-react";
import type {
  TutorConversation,
  VoiceSessionSummary,
  VoiceTranscriptTurn,
} from "@prepai/shared-types";
import { prepAiClient } from "@/lib/api";
import { useAuth } from "@/lib/auth-context";

export default function ConversationHistoryPage() {
  const { user, loading: authLoading } = useAuth();
  const [search, setSearch] = useState("");
  const [voiceSessions, setVoiceSessions] = useState<VoiceSessionSummary[]>([]);
  const [tutorConvs, setTutorConvs] = useState<TutorConversation[]>([]);
  const [selectedTranscript, setSelectedTranscript] = useState<{
    session: VoiceSessionSummary;
    turns: VoiceTranscriptTurn[];
  } | null>(null);

  const loadAll = async (q?: string) => {
    if (!user) return;
    const [voice, tutor] = await Promise.all([
      prepAiClient.listVoiceHistory(q).catch(() => []),
      prepAiClient.listTutorConversations(q).catch(() => []),
    ]);
    setVoiceSessions(voice);
    setTutorConvs(tutor);
  };

  useEffect(() => {
    if (user) void loadAll();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user]);

  const handleOpenVoice = async (sessionId: string) => {
    const detail = await prepAiClient.getVoiceHistoryDetail(sessionId);
    setSelectedTranscript({ session: detail.session, turns: detail.transcripts });
  };

  const handleDeleteVoice = async (sessionId: string) => {
    await prepAiClient.deleteVoiceHistory(sessionId);
    setVoiceSessions((prev) => prev.filter((s) => s.sessionId !== sessionId));
    if (selectedTranscript?.session.sessionId === sessionId) setSelectedTranscript(null);
  };

  const handleDeleteTutor = async (convId: string) => {
    await prepAiClient.deleteTutorConversation(convId);
    setTutorConvs((prev) => prev.filter((c) => c.id !== convId));
  };

  if (authLoading) {
    return <p className="text-[14px] text-[var(--ink-muted)]">Checking session...</p>;
  }

  if (!user) {
    return (
      <div className="surface-card max-w-xl space-y-4 p-8">
        <h1 className="font-display text-3xl text-[var(--ink)]">Sign in for History</h1>
        <p className="text-[14.5px] text-[var(--ink-secondary)]">
          View, search, and delete saved transcripts and consented recordings. Sessions started in
          <strong> Do Not Save</strong> mode never appear here.
        </p>
        <Link
          href="/auth"
          className="inline-flex items-center gap-2 rounded-lg bg-[var(--accent)] px-4 py-2.5 text-[13.5px] font-medium text-white"
        >
          <LogIn className="h-4 w-4" />
          <span>Go to Sign In</span>
        </Link>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="font-display text-3xl text-[var(--ink)] sm:text-4xl">
            Conversation History
          </h1>
          <p className="mt-1 text-[14.5px] text-[var(--ink-secondary)]">
            Only saved conversations are shown. Sessions started in <strong>Do Not Save</strong>{" "}
            mode are never persisted.
          </p>
        </div>
        <div className="relative w-full sm:w-72">
          <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-[var(--ink-muted)]" />
          <input
            type="text"
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              void loadAll(e.target.value);
            }}
            placeholder="Search transcripts or topics..."
            className="w-full rounded-lg border border-[var(--border-strong)] bg-[var(--surface)] py-2 pl-9 pr-3 text-[13px]"
          />
        </div>
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <section className="surface-card space-y-3 p-5">
          <h2 className="flex items-center gap-2 text-[14.5px] font-semibold text-[var(--ink)]">
            <Mic className="h-4 w-4 text-[var(--accent)]" />
            Saved Voice Sessions ({voiceSessions.length})
          </h2>
          {voiceSessions.length === 0 ? (
            <p className="text-[13px] text-[var(--ink-muted)]">
              No saved voice transcripts yet.
            </p>
          ) : (
            voiceSessions.map((vs) => (
              <div
                key={vs.sessionId}
                className="flex items-center justify-between gap-3 rounded-lg border border-[var(--border)] p-3"
              >
                <button
                  type="button"
                  onClick={() => handleOpenVoice(vs.sessionId)}
                  className="min-w-0 flex-1 text-left"
                >
                  <div className="truncate text-[13.5px] font-semibold text-[var(--ink)]">
                    {vs.topicTitle || "Voice Tutoring Session"}
                  </div>
                  <div className="text-[11.5px] text-[var(--ink-muted)]">
                    {vs.language.toUpperCase()} · {vs.saveMode} · {vs.durationSeconds ?? 0}s
                  </div>
                </button>
                <button
                  type="button"
                  onClick={() => handleDeleteVoice(vs.sessionId)}
                  aria-label="Delete voice session"
                  className="p-1.5 text-[var(--ink-muted)] hover:text-[#a1300a]"
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              </div>
            ))
          )}
        </section>

        <section className="surface-card space-y-3 p-5">
          <h2 className="flex items-center gap-2 text-[14.5px] font-semibold text-[var(--ink)]">
            <MessageSquare className="h-4 w-4 text-[var(--accent)]" />
            AI Tutor Threads ({tutorConvs.length})
          </h2>
          {tutorConvs.length === 0 ? (
            <p className="text-[13px] text-[var(--ink-muted)]">No saved AI Tutor threads yet.</p>
          ) : (
            tutorConvs.map((c) => (
              <div
                key={c.id}
                className="flex items-center justify-between gap-3 rounded-lg border border-[var(--border)] p-3"
              >
                <Link href="/tutor" className="min-w-0 flex-1">
                  <div className="truncate text-[13.5px] font-semibold text-[var(--ink)]">
                    {c.title}
                  </div>
                  <div className="text-[11.5px] text-[var(--ink-muted)]">
                    {c.language.toUpperCase()} · {c.messageCount} messages
                  </div>
                </Link>
                <button
                  type="button"
                  onClick={() => handleDeleteTutor(c.id)}
                  aria-label="Delete tutor conversation"
                  className="p-1.5 text-[var(--ink-muted)] hover:text-[#a1300a]"
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              </div>
            ))
          )}
        </section>
      </div>

      {selectedTranscript && (
        <section className="surface-card space-y-3 p-6">
          <div className="flex items-center justify-between border-b border-[var(--border)] pb-3">
            <div className="flex items-center gap-2">
              <History className="h-4 w-4 text-[var(--accent)]" />
              <h2 className="text-[15px] font-semibold text-[var(--ink)]">
                Transcript · {selectedTranscript.session.topicTitle || "Voice Session"}
              </h2>
            </div>
            <button
              type="button"
              onClick={() => setSelectedTranscript(null)}
              className="text-[12.5px] font-medium text-[var(--ink-muted)] hover:text-[var(--ink)]"
            >
              Close
            </button>
          </div>
          {selectedTranscript.turns.length === 0 ? (
            <p className="text-[13px] text-[var(--ink-muted)]">No transcript turns recorded.</p>
          ) : (
            <div className="space-y-2">
              {selectedTranscript.turns.map((t) => (
                <div
                  key={t.id}
                  className="rounded-lg border border-[var(--border)] bg-[var(--canvas)] px-3.5 py-2 text-[13.5px]"
                >
                  <strong className="text-[var(--accent)]">
                    {t.role === "user" ? "You" : "Tutor"}:
                  </strong>{" "}
                  {t.text}
                </div>
              ))}
            </div>
          )}
        </section>
      )}
    </div>
  );
}
