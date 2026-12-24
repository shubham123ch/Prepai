"use client";

import Link from "next/link";
import { useEffect, useRef, useState, type FormEvent } from "react";
import {
  AlertTriangle,
  Globe,
  Mic,
  MicOff,
  PhoneOff,
  Send,
  ShieldCheck,
  Volume2,
} from "lucide-react";
import type {
  ConversationSaveMode,
  LanguageMode,
  StructuredSubject,
  SyllabusSummary,
  VoiceConfigResponse,
  VoiceSessionSummary,
} from "@prepai/shared-types";
import { prepAiClient } from "@/lib/api";
import { useAuth } from "@/lib/auth-context";

const STORAGE_MODES: Array<{
  mode: ConversationSaveMode;
  title: string;
  description: string;
  badge: string;
}> = [
  {
    mode: "none",
    title: "Do Not Save",
    description:
      "Temporary session only. Neither transcripts nor audio recordings are persisted after closing.",
    badge: "Default",
  },
  {
    mode: "transcript",
    title: "Transcript Only",
    description:
      "Saves conversation text to your private history for search and review. Raw audio is never saved.",
    badge: "Text",
  },
  {
    mode: "audio_transcript",
    title: "Audio + Transcript",
    description:
      "Stores both text and private audio recording only after separate, explicit recording consent.",
    badge: "Consent required",
  },
];

export default function VoiceTutorPage() {
  const { user } = useAuth();
  const [config, setConfig] = useState<VoiceConfigResponse | null>(null);
  const [syllabuses, setSyllabuses] = useState<SyllabusSummary[]>([]);
  const [syllabusId, setSyllabusId] = useState("");
  const [subjects, setSubjects] = useState<StructuredSubject[]>([]);
  const [topicId, setTopicId] = useState("");

  const [language, setLanguage] = useState<LanguageMode>("hinglish");
  const [saveMode, setSaveMode] = useState<ConversationSaveMode>("none");
  const [recordingConsent, setRecordingConsent] = useState(false);
  const [muted, setMuted] = useState(false);

  const [activeSession, setActiveSession] = useState<VoiceSessionSummary | null>(null);
  const [captions, setCaptions] = useState<Array<{ role: "user" | "assistant"; text: string }>>([]);
  const [fallbackInput, setFallbackInput] = useState("");
  const [tokenStatus, setTokenStatus] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [starting, setStarting] = useState(false);
  const startedAtRef = useRef<number>(0);

  useEffect(() => {
    let active = true;
    prepAiClient
      .getVoiceConfig()
      .then((res) => {
        if (active) {
          setConfig(res);
          setSaveMode(res.defaultSaveMode);
        }
      })
      .catch(() => {
        if (active) setConfig(null);
      });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (!user) return;
    prepAiClient
      .listSyllabuses()
      .then((list) => {
        setSyllabuses(list);
        if (list[0]) setSyllabusId((prev) => prev || list[0].id);
      })
      .catch(() => {});
  }, [user]);

  useEffect(() => {
    if (!user || !syllabusId) {
      setSubjects([]);
      setTopicId("");
      return;
    }
    prepAiClient
      .getSyllabusTopics(syllabusId)
      .then((res) => {
        setSubjects(res.subjects);
        setTopicId(res.subjects[0]?.chapters[0]?.topics[0]?.id ?? "");
      })
      .catch(() => {});
  }, [user, syllabusId]);

  const flatTopics = subjects.flatMap((s) =>
    s.chapters.flatMap((c) => c.topics.map((t) => ({ id: t.id, label: `${s.name} · ${t.title}` })))
  );

  const canStart =
    Boolean(user) && (saveMode !== "audio_transcript" || recordingConsent) && !activeSession;

  const handleStart = async () => {
    if (!canStart) return;
    setStarting(true);
    setError(null);
    setTokenStatus(null);
    setCaptions([]);

    try {
      const session = await prepAiClient.createVoiceSession({
        syllabusId: syllabusId || undefined,
        topicId: topicId || undefined,
        language,
        saveMode,
        recordingConsentAccepted: recordingConsent,
        consentPolicyVersion: config?.consentPolicyVersion ?? "2026-12-v1",
      });
      setActiveSession(session);
      startedAtRef.current = Date.now();

      try {
        const tok = await prepAiClient.mintVoiceToken(session.sessionId);
        setTokenStatus(`Ephemeral token minted (${tok.model}, ${tok.apiVersion}).`);
      } catch (tokErr) {
        setTokenStatus(
          tokErr instanceof Error
            ? `Session active in text fallback mode — live audio unavailable: ${tokErr.message}`
            : "Session active in text fallback mode — live audio token unavailable."
        );
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not start voice session.");
    } finally {
      setStarting(false);
    }
  };

  const handleSendCaption = async (e: FormEvent) => {
    e.preventDefault();
    if (!activeSession || !fallbackInput.trim()) return;
    const text = fallbackInput.trim();
    setFallbackInput("");
    setCaptions((prev) => [...prev, { role: "user", text }]);
    try {
      const res = await prepAiClient.appendVoiceTranscript(activeSession.sessionId, "user", text);
      if (!res.persisted && activeSession.saveMode === "none") {
        setTokenStatus("Do Not Save mode active — turn kept in memory only, never persisted.");
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not record caption.");
    }
  };

  const handleEnd = async () => {
    if (!activeSession) return;
    const elapsed = Math.max(1, Math.round((Date.now() - startedAtRef.current) / 1000));
    try {
      await prepAiClient.completeVoiceSession(activeSession.sessionId, elapsed);
    } catch {
      // Clear local session state cleanly even if network dropped
    }
    setActiveSession(null);
    setTokenStatus("Session closed.");
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="font-display text-3xl font-normal tracking-tight text-[var(--ink)] sm:text-4xl">
            Voice Tutor <span className="italic text-[var(--accent)]">Studio</span>
          </h1>
          <p className="mt-1 max-w-2xl text-[14.5px] text-[var(--ink-secondary)]">
            Real-time bilingual voice tutoring with short-lived ephemeral tokens, explicit audio
            recording consent, and text fallback when live audio credentials are unavailable.
          </p>
        </div>
        <span
          className={`inline-flex w-fit items-center gap-1.5 rounded-md border px-3 py-1.5 text-[12px] font-semibold ${
            config?.liveModelConfigured
              ? "border-[#b9dfc9] bg-[var(--success-soft)] text-[var(--success)]"
              : "border-[#e7cba8] bg-[var(--warning-soft)] text-[var(--warning)]"
          }`}
        >
          <AlertTriangle className="h-3.5 w-3.5" />
          <span>
            {config?.liveModelConfigured
              ? "Live Voice Configured"
              : "Text Fallback · Valid Gemini Key Required"}
          </span>
        </span>
      </div>

      {error && (
        <div
          role="alert"
          className="flex items-start gap-2 rounded-xl border border-[#e7cba8] bg-[var(--warning-soft)] px-4 py-3 text-[13px] text-[var(--warning)]"
        >
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {tokenStatus && (
        <div className="rounded-xl border border-[var(--border-strong)] bg-[var(--surface)] px-4 py-2.5 text-[12.5px] text-[var(--ink-secondary)]">
          {tokenStatus}
        </div>
      )}

      <div className="grid gap-6 lg:grid-cols-3">
        {/* Session Stage */}
        <section className="surface-card flex flex-col justify-between p-6 lg:col-span-2">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--border)] pb-4">
            <div className="flex flex-wrap gap-2">
              {user && syllabuses.length > 0 ? (
                <>
                  <select
                    value={syllabusId}
                    onChange={(e) => setSyllabusId(e.target.value)}
                    disabled={Boolean(activeSession)}
                    className="rounded-lg border border-[var(--border-strong)] bg-[var(--surface)] px-2.5 py-1.5 text-[12.5px]"
                  >
                    <option value="">General</option>
                    {syllabuses.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.title}
                      </option>
                    ))}
                  </select>
                  {flatTopics.length > 0 && (
                    <select
                      value={topicId}
                      onChange={(e) => setTopicId(e.target.value)}
                      disabled={Boolean(activeSession)}
                      className="rounded-lg border border-[var(--border-strong)] bg-[var(--surface)] px-2.5 py-1.5 text-[12.5px]"
                    >
                      <option value="">All topics</option>
                      {flatTopics.map((t) => (
                        <option key={t.id} value={t.id}>
                          {t.label}
                        </option>
                      ))}
                    </select>
                  )}
                </>
              ) : (
                <div className="text-[13px] font-medium text-[var(--ink-secondary)]">
                  {user ? "Upload a syllabus to link a topic" : "Sign in to start a voice session"}
                </div>
              )}
            </div>
            <div className="inline-flex items-center gap-2 rounded-full border border-[var(--border)] bg-[var(--canvas)] px-3 py-1 text-[12px] font-medium text-[var(--ink-secondary)]">
              <span
                className={`h-2 w-2 rounded-full ${
                  activeSession ? "bg-[var(--success)]" : "bg-[var(--ink-muted)]"
                }`}
              />
              <span>{activeSession ? `Active · ${activeSession.saveMode}` : "Idle"}</span>
            </div>
          </div>

          <div className="my-6 flex flex-col items-center justify-center rounded-xl border border-dashed border-[var(--border-strong)] bg-[var(--canvas)] px-6 py-8 text-center">
            <div className="flex h-14 w-14 items-center justify-center rounded-full bg-[var(--accent-soft)] text-[var(--accent)]">
              <Mic className="h-6 w-6" strokeWidth={1.6} />
            </div>
            <h2 className="mt-3 text-[15.5px] font-semibold text-[var(--ink)]">
              {activeSession ? "Session active — captions & text fallback" : "Ready to start"}
            </h2>
            {saveMode === "audio_transcript" && recordingConsent && (
              <div className="mt-3 inline-flex items-center gap-1.5 rounded-full bg-[var(--warning-soft)] px-3 py-1 text-[12px] font-semibold text-[var(--warning)]">
                <span className="h-2 w-2 rounded-full bg-[var(--warning)]" />
                <span>Recording Consent Armed (Audio + Transcript)</span>
              </div>
            )}
            {captions.length > 0 && (
              <div className="mt-5 w-full max-w-lg space-y-2 text-left">
                {captions.map((c, idx) => (
                  <div
                    key={idx}
                    className="rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-[13px]"
                  >
                    <strong className="text-[var(--accent)]">
                      {c.role === "user" ? "You" : "Tutor"}:
                    </strong>{" "}
                    {c.text}
                  </div>
                ))}
              </div>
            )}
          </div>

          {activeSession && (
            <form onSubmit={handleSendCaption} className="mb-4 flex gap-2">
              <input
                type="text"
                value={fallbackInput}
                onChange={(e) => setFallbackInput(e.target.value)}
                placeholder="Type a caption / text fallback message..."
                className="flex-1 rounded-lg border border-[var(--border-strong)] px-3 py-2 text-[13px]"
              />
              <button
                type="submit"
                className="inline-flex items-center gap-1.5 rounded-lg bg-[var(--accent)] px-3.5 py-2 text-[13px] font-medium text-white"
              >
                <Send className="h-3.5 w-3.5" /> Send
              </button>
            </form>
          )}

          <div className="flex flex-wrap items-center justify-between gap-4 border-t border-[var(--border)] pt-4">
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setMuted((m) => !m)}
                className="inline-flex items-center gap-2 rounded-lg border border-[var(--border-strong)] bg-[var(--surface)] px-3.5 py-2 text-[13px] font-medium text-[var(--ink)] hover:bg-[var(--surface-subtle)]"
              >
                {muted ? <MicOff className="h-4 w-4" /> : <Volume2 className="h-4 w-4" />}
                <span>{muted ? "Muted" : "Audio On"}</span>
              </button>
              {user ? (
                <button
                  type="button"
                  disabled={!canStart || starting}
                  onClick={handleStart}
                  className="inline-flex items-center gap-2 rounded-lg bg-[var(--accent)] px-4 py-2 text-[13px] font-medium text-white hover:bg-[var(--accent-hover)] disabled:opacity-60"
                >
                  <Mic className="h-4 w-4" />
                  <span>{starting ? "Starting..." : "Start Session"}</span>
                </button>
              ) : (
                <Link
                  href="/auth"
                  className="inline-flex items-center gap-2 rounded-lg bg-[var(--accent)] px-4 py-2 text-[13px] font-medium text-white hover:bg-[var(--accent-hover)]"
                >
                  Sign In to Start
                </Link>
              )}
            </div>
            <button
              type="button"
              disabled={!activeSession}
              onClick={handleEnd}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--border)] px-3.5 py-2 text-[13px] font-medium text-[var(--ink)] disabled:text-[var(--ink-muted)] disabled:cursor-not-allowed"
            >
              <PhoneOff className="h-4 w-4" />
              <span>End</span>
            </button>
          </div>
        </section>

        {/* Language & Privacy Controls */}
        <aside className="space-y-5">
          <div className="surface-card p-5">
            <div className="flex items-center gap-2 text-[13.5px] font-semibold text-[var(--ink)]">
              <Globe className="h-4 w-4 text-[var(--accent)]" />
              <span>Conversation Language</span>
            </div>
            <div className="mt-3 grid grid-cols-3 gap-2">
              {(
                [
                  { code: "en", label: "English" },
                  { code: "hi", label: "हिन्दी" },
                  { code: "hinglish", label: "Hinglish" },
                ] as const
              ).map((item) => (
                <button
                  key={item.code}
                  type="button"
                  aria-pressed={language === item.code}
                  onClick={() => setLanguage(item.code)}
                  className={`rounded-lg border px-2 py-2 text-[12.5px] font-medium ${
                    language === item.code
                      ? "border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]"
                      : "border-[var(--border)] bg-[var(--surface)] text-[var(--ink-secondary)] hover:bg-[var(--surface-subtle)]"
                  }`}
                >
                  {item.label}
                </button>
              ))}
            </div>
          </div>

          <div className="surface-card p-5">
            <div className="flex items-center gap-2 text-[13.5px] font-semibold text-[var(--ink)]">
              <ShieldCheck className="h-4 w-4 text-[var(--accent)]" />
              <span>Conversation Storage Mode</span>
            </div>
            <p className="mt-1 text-[12px] leading-relaxed text-[var(--ink-muted)]">
              Microphone access is never treated as permission to record or store audio.
            </p>

            <div className="mt-3.5 space-y-2.5">
              {STORAGE_MODES.map((opt) => {
                const selected = saveMode === opt.mode;
                return (
                  <button
                    key={opt.mode}
                    type="button"
                    disabled={Boolean(activeSession)}
                    onClick={() => {
                      setSaveMode(opt.mode);
                      if (opt.mode !== "audio_transcript") setRecordingConsent(false);
                    }}
                    className={`w-full rounded-lg border p-3 text-left ${
                      selected
                        ? "border-[var(--accent)] bg-[var(--accent-soft)]/60"
                        : "border-[var(--border)] bg-[var(--surface)] hover:bg-[var(--surface-subtle)]"
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[13px] font-semibold text-[var(--ink)]">
                        {opt.title}
                      </span>
                      <span className="rounded border border-[var(--border)] bg-[var(--surface)] px-1.5 py-0.5 text-[10px] font-semibold text-[var(--ink-muted)]">
                        {opt.badge}
                      </span>
                    </div>
                    <p className="mt-1 text-[12px] leading-relaxed text-[var(--ink-secondary)]">
                      {opt.description}
                    </p>
                  </button>
                );
              })}
            </div>

            {saveMode === "audio_transcript" && (
              <label className="mt-3.5 flex cursor-pointer items-start gap-2.5 rounded-lg border border-[#e7cba8] bg-[var(--warning-soft)] p-3 text-[12px] text-[var(--warning)]">
                <input
                  type="checkbox"
                  checked={recordingConsent}
                  onChange={(e) => setRecordingConsent(e.target.checked)}
                  className="mt-0.5 accent-[var(--accent)]"
                />
                <span>
                  I explicitly consent to private audio recording &amp; storage under policy{" "}
                  <strong className="font-mono">
                    {config?.consentPolicyVersion ?? "2026-12-v1"}
                  </strong>
                  .
                </span>
              </label>
            )}

            {config && (
              <dl className="mt-4 grid grid-cols-2 gap-2 border-t border-[var(--border)] pt-3 text-[11.5px]">
                <div>
                  <dt className="text-[var(--ink-muted)]">Max Session</dt>
                  <dd className="font-semibold text-[var(--ink)]">{config.maxSessionMinutes} min</dd>
                </div>
                <div>
                  <dt className="text-[var(--ink-muted)]">Token TTL</dt>
                  <dd className="font-semibold text-[var(--ink)]">{config.tokenTtlSeconds} sec</dd>
                </div>
                <div>
                  <dt className="text-[var(--ink-muted)]">Concurrent Cap</dt>
                  <dd className="font-semibold text-[var(--ink)]">
                    {config.maxConcurrentSessions} sessions
                  </dd>
                </div>
                <div>
                  <dt className="text-[var(--ink-muted)]">Audio Storage</dt>
                  <dd className="font-semibold text-[var(--ink)]">
                    {config.audioStorageAllowed ? "Enabled" : "Disabled"}
                  </dd>
                </div>
              </dl>
            )}
          </div>
        </aside>
      </div>
    </div>
  );
}
