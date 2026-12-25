"use client";

import Link from "next/link";
import { useState } from "react";
import { GraduationCap, Send, Sparkles } from "lucide-react";
import { AiKeyBar } from "@/components/AiKeyBar";
import { useAuth } from "@/lib/auth-context";
import { studioRequest } from "@/lib/studio-api";

interface TeacherTurn {
  role: "teacher" | "student";
  text: string;
  boardNotes?: string[];
  checkpointQuestion?: string;
  examTip?: string;
}

export default function AiTeacherPage() {
  const { user, loading: authLoading } = useAuth();
  const [examName, setExamName] = useState("SSC CGL / UPSC / GATE");
  const [subjectName, setSubjectName] = useState("Core Subject");
  const [topicTitle, setTopicTitle] = useState("");
  const [language, setLanguage] = useState<"en" | "hi" | "hinglish">("hinglish");
  const [turns, setTurns] = useState<TeacherTurn[]>([]);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const sendTurn = async (message: string, reset = false) => {
    if (!topicTitle.trim()) return;
    setBusy(true);
    setError(null);
    const history = reset ? [] : turns.map((t) => ({ role: t.role, text: t.text }));
    try {
      const res = await studioRequest<{
        lessonText: string;
        boardNotes: string[];
        checkpointQuestion: string;
        examTip: string;
      }>("/ai-teacher/turn", {
        method: "POST",
        body: JSON.stringify({
          examName,
          subjectName,
          topicTitle: topicTitle.trim(),
          language,
          history,
          studentMessage: message,
        }),
      });
      const next: TeacherTurn[] = reset ? [] : [...turns];
      if (!reset && message.trim()) {
        next.push({ role: "student", text: message.trim() });
      }
      next.push({
        role: "teacher",
        text: res.lessonText,
        boardNotes: res.boardNotes,
        checkpointQuestion: res.checkpointQuestion,
        examTip: res.examTip,
      });
      setTurns(next);
      setInput("");
    } catch (err) {
      setError(err instanceof Error ? err.message : "AI Teacher failed");
    } finally {
      setBusy(false);
    }
  };

  if (authLoading) return <div className="surface-card p-6 text-sm">Checking session…</div>;
  if (!user) {
    return (
      <div className="surface-card space-y-3 p-8">
        <h1 className="font-display text-3xl text-[var(--ink)]">AI Classroom Teacher</h1>
        <p className="text-[14px] text-[var(--ink-secondary)]">
          Sign in to start an interactive classroom lesson with board notes, checkpoints, and exam
          traps.
        </p>
        <Link href="/auth" className="inline-flex rounded-lg bg-[var(--accent)] px-4 py-2 text-[13px] font-medium text-white">
          Sign In
        </Link>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <div>
        <h1 className="font-display text-3xl tracking-tight text-[var(--ink)] sm:text-4xl">
          Interactive AI Teacher Classroom
        </h1>
        <p className="mt-1 text-[14.5px] text-[var(--ink-secondary)]">
          Step-by-step live classroom teaching with notebook-ready board notes, checkpoint
          questions, and exam tips in English, Hindi, or Hinglish.
        </p>
      </div>

      <AiKeyBar />

      {error && (
        <div className="rounded-xl border border-[var(--warning)]/30 bg-[var(--warning-soft)] p-3.5 text-[13px] text-[var(--warning)]">
          {error}
        </div>
      )}

      <section className="surface-card space-y-3 p-5">
        <div className="grid gap-3 sm:grid-cols-4">
          <input value={examName} onChange={(e) => setExamName(e.target.value)} placeholder="Exam" className="rounded-lg border border-[var(--border-strong)] px-3 py-2 text-[13px]" />
          <input value={subjectName} onChange={(e) => setSubjectName(e.target.value)} placeholder="Subject" className="rounded-lg border border-[var(--border-strong)] px-3 py-2 text-[13px]" />
          <input value={topicTitle} onChange={(e) => setTopicTitle(e.target.value)} placeholder="Topic to teach (required)" className="rounded-lg border border-[var(--border-strong)] px-3 py-2 text-[13px]" />
          <select value={language} onChange={(e) => setLanguage(e.target.value as typeof language)} className="rounded-lg border border-[var(--border-strong)] px-3 py-2 text-[13px]">
            <option value="en">English</option>
            <option value="hi">Hindi (हिन्दी)</option>
            <option value="hinglish">Hinglish</option>
          </select>
        </div>
        <button
          type="button"
          disabled={busy || !topicTitle.trim()}
          onClick={() => void sendTurn("Start teaching this topic from basics.", true)}
          className="inline-flex items-center gap-2 rounded-lg bg-[var(--accent)] px-4 py-2 text-[13px] font-medium text-white hover:bg-[var(--accent-hover)] disabled:opacity-50"
        >
          <Sparkles className="h-3.5 w-3.5" />
          <span>{busy && turns.length === 0 ? "Starting Class…" : "Start Class Lesson"}</span>
        </button>
      </section>

      {turns.length > 0 && (
        <section className="space-y-4">
          {turns.map((t, idx) => (
            <div
              key={idx}
              className={
                t.role === "teacher"
                  ? "surface-card space-y-3 p-5"
                  : "ml-auto max-w-2xl rounded-xl border border-[var(--accent)]/30 bg-[var(--accent-soft)] px-4 py-3 text-[13.5px]"
              }
            >
              {t.role === "teacher" && (
                <div className="flex items-center gap-1.5 text-xs font-semibold text-[var(--accent)]">
                  <GraduationCap className="h-4 w-4" /> AI Teacher
                </div>
              )}
              <div className="whitespace-pre-wrap text-[13.5px] leading-relaxed text-[var(--ink)]">
                {t.text}
              </div>
              {t.boardNotes && t.boardNotes.length > 0 && (
                <div className="surface-subtle p-3 text-xs">
                  <div className="mb-1 font-semibold text-[var(--ink)]">Board Notes (Copy to Notebook)</div>
                  <ul className="space-y-1 text-[var(--ink-secondary)]">
                    {t.boardNotes.map((bn, i) => (
                      <li key={i}>• {bn}</li>
                    ))}
                  </ul>
                </div>
              )}
              {t.checkpointQuestion && (
                <div className="rounded-lg border border-[var(--accent)]/25 bg-[var(--accent-soft)]/50 p-3 text-xs text-[var(--ink)]">
                  <strong>Checkpoint Question:</strong> {t.checkpointQuestion}
                </div>
              )}
              {t.examTip && (
                <div className="rounded-lg border border-[var(--warning)]/25 bg-[var(--warning-soft)] p-2.5 text-xs text-[var(--warning)]">
                  <strong>Exam Tip:</strong> {t.examTip}
                </div>
              )}
            </div>
          ))}

          <div className="flex gap-2">
            <input
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && input.trim() && !busy) {
                  void sendTurn(input);
                }
              }}
              placeholder="Answer the checkpoint question or ask a follow-up doubt…"
              className="flex-1 rounded-lg border border-[var(--border-strong)] bg-[var(--surface)] px-3.5 py-2.5 text-[13.5px]"
            />
            <button
              type="button"
              disabled={busy || !input.trim()}
              onClick={() => void sendTurn(input)}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[var(--accent)] px-4 py-2.5 text-[13px] font-medium text-white hover:bg-[var(--accent-hover)] disabled:opacity-50"
            >
              <Send className="h-3.5 w-3.5" /> Send
            </button>
          </div>
        </section>
      )}
    </div>
  );
}
