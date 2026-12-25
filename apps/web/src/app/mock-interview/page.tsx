"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { Briefcase, Send, Sparkles } from "lucide-react";
import { AiKeyBar } from "@/components/AiKeyBar";
import { useAuth } from "@/lib/auth-context";
import { studioRequest } from "@/lib/studio-api";

interface InterviewEval {
  overallScore: number;
  clarity: number;
  technicalAccuracy: number;
  structureAndConfidence: number;
  strengths: string[];
  improvements: string[];
  idealAnswer: string;
}

interface InterviewMessage {
  role: "interviewer" | "candidate";
  text: string;
  comment?: string;
  tip?: string;
  evaluation?: InterviewEval | null;
}

interface InterviewSession {
  id: string;
  examName: string;
  interviewType: string;
  focusTopic: string;
  messages: InterviewMessage[];
}

export default function MockInterviewPage() {
  const { user, loading: authLoading } = useAuth();
  const [sessions, setSessions] = useState<InterviewSession[]>([]);
  const [activeSessionId, setActiveSessionId] = useState<string | null>(null);
  const [messages, setMessages] = useState<InterviewMessage[]>([]);
  const [examName, setExamName] = useState("UPSC CSE / IBPS PO / Technical");
  const [interviewType, setInterviewType] = useState("Personality Test / Panel Interview");
  const [focusTopic, setFocusTopic] = useState("Profile, Governance & Current Affairs");
  const [language, setLanguage] = useState<"en" | "hi" | "hinglish">("en");
  const [answer, setAnswer] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!user) return;
    try {
      setSessions(await studioRequest<InterviewSession[]>("/mock-interview/sessions"));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load mock interviews");
    }
  }, [user]);

  useEffect(() => {
    void load();
  }, [load]);

  const startInterview = async () => {
    setBusy(true);
    setError(null);
    try {
      const res = await studioRequest<{ sessionId: string; messages: InterviewMessage[] }>(
        "/mock-interview/turn",
        {
          method: "POST",
          body: JSON.stringify({ examName, interviewType, focusTopic, language }),
        }
      );
      setActiveSessionId(res.sessionId);
      setMessages(res.messages);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not start mock interview");
    } finally {
      setBusy(false);
    }
  };

  const submitAnswer = async () => {
    if (!activeSessionId || !answer.trim()) return;
    setBusy(true);
    setError(null);
    try {
      const res = await studioRequest<{ sessionId: string; messages: InterviewMessage[] }>(
        "/mock-interview/turn",
        {
          method: "POST",
          body: JSON.stringify({
            sessionId: activeSessionId,
            examName,
            interviewType,
            focusTopic,
            language,
            candidateAnswer: answer.trim(),
          }),
        }
      );
      setMessages(res.messages);
      setAnswer("");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Evaluation failed");
    } finally {
      setBusy(false);
    }
  };

  if (authLoading) return <div className="surface-card p-6 text-sm">Checking session…</div>;
  if (!user) {
    return (
      <div className="surface-card space-y-3 p-8">
        <h1 className="font-display text-3xl text-[var(--ink)]">Mock Interview Panel</h1>
        <p className="text-[14px] text-[var(--ink-secondary)]">
          Sign in to practice realistic competitive exam interviews with rubric scoring and ideal
          answer feedback.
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
          Mock Interview Simulator
        </h1>
        <p className="mt-1 text-[14.5px] text-[var(--ink-secondary)]">
          Practice UPSC Personality Test, Banking/IBPS, or Technical panel interviews with instant
          rubric scores (Clarity, Technical Accuracy, Structure) and ideal model answers.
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
          <input value={examName} onChange={(e) => setExamName(e.target.value)} placeholder="Exam Name" className="rounded-lg border border-[var(--border-strong)] px-3 py-2 text-[13px]" />
          <select value={interviewType} onChange={(e) => setInterviewType(e.target.value)} className="rounded-lg border border-[var(--border-strong)] px-3 py-2 text-[13px]">
            <option>Personality Test / Panel Interview</option>
            <option>Technical Domain Interview</option>
            <option>Banking / IBPS PO Interview</option>
            <option>HR &amp; Situational Judgement</option>
          </select>
          <input value={focusTopic} onChange={(e) => setFocusTopic(e.target.value)} placeholder="Focus Area / Optional Subject" className="rounded-lg border border-[var(--border-strong)] px-3 py-2 text-[13px]" />
          <select value={language} onChange={(e) => setLanguage(e.target.value as typeof language)} className="rounded-lg border border-[var(--border-strong)] px-3 py-2 text-[13px]">
            <option value="en">English</option>
            <option value="hi">Hindi</option>
            <option value="hinglish">Hinglish</option>
          </select>
        </div>
        <button
          type="button"
          disabled={busy}
          onClick={() => void startInterview()}
          className="inline-flex items-center gap-2 rounded-lg bg-[var(--accent)] px-4 py-2 text-[13px] font-medium text-white hover:bg-[var(--accent-hover)] disabled:opacity-50"
        >
          <Sparkles className="h-3.5 w-3.5" />
          <span>{busy && !activeSessionId ? "Preparing Panel…" : "Start New Mock Interview"}</span>
        </button>
      </section>

      {messages.length > 0 && (
        <section className="space-y-4">
          {messages.map((m, idx) => (
            <div key={idx} className="space-y-3">
              {m.evaluation && (
                <div className="surface-card space-y-2.5 border-l-4 border-l-[var(--accent)] p-4 text-xs">
                  <div className="flex flex-wrap items-center gap-3 font-semibold text-[var(--ink)]">
                    <span>Score: {m.evaluation.overallScore}/10</span>
                    <span className="text-[var(--ink-secondary)]">Clarity: {m.evaluation.clarity}/10</span>
                    <span className="text-[var(--ink-secondary)]">Accuracy: {m.evaluation.technicalAccuracy}/10</span>
                    <span className="text-[var(--ink-secondary)]">Structure: {m.evaluation.structureAndConfidence}/10</span>
                  </div>
                  {m.evaluation.strengths?.length > 0 && (
                    <div className="text-[var(--success)]">
                      <strong>Strengths:</strong> {m.evaluation.strengths.join(" · ")}
                    </div>
                  )}
                  {m.evaluation.improvements?.length > 0 && (
                    <div className="text-[var(--warning)]">
                      <strong>Improve:</strong> {m.evaluation.improvements.join(" · ")}
                    </div>
                  )}
                  {m.evaluation.idealAnswer && (
                    <div className="surface-subtle p-2.5 text-[var(--ink)]">
                      <strong>Ideal Model Answer:</strong> {m.evaluation.idealAnswer}
                    </div>
                  )}
                </div>
              )}

              <div
                className={
                  m.role === "interviewer"
                    ? "surface-card space-y-1.5 p-5"
                    : "ml-auto max-w-2xl rounded-xl border border-[var(--accent)]/30 bg-[var(--accent-soft)] px-4 py-3 text-[13.5px]"
                }
              >
                {m.role === "interviewer" && (
                  <div className="flex items-center gap-1.5 text-xs font-semibold text-[var(--accent)]">
                    <Briefcase className="h-3.5 w-3.5" /> Interview Panel
                  </div>
                )}
                {m.comment && <p className="text-xs italic text-[var(--ink-muted)]">{m.comment}</p>}
                <p className="text-[14px] font-medium text-[var(--ink)]">{m.text}</p>
                {m.tip && <p className="text-xs text-[var(--ink-secondary)]">Tip: {m.tip}</p>}
              </div>
            </div>
          ))}

          <div className="space-y-2">
            <textarea
              rows={3}
              value={answer}
              onChange={(e) => setAnswer(e.target.value)}
              placeholder="Type your spoken/structured interview answer here…"
              className="w-full rounded-lg border border-[var(--border-strong)] bg-[var(--surface)] px-3.5 py-2.5 text-[13.5px]"
            />
            <button
              type="button"
              disabled={busy || !answer.trim()}
              onClick={() => void submitAnswer()}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[var(--accent)] px-4 py-2 text-[13px] font-medium text-white hover:bg-[var(--accent-hover)] disabled:opacity-50"
            >
              <Send className="h-3.5 w-3.5" />
              <span>{busy ? "Evaluating Answer…" : "Submit Answer & Get Feedback"}</span>
            </button>
          </div>
        </section>
      )}

      {sessions.length > 0 && messages.length === 0 && (
        <section className="surface-card space-y-2 p-5">
          <div className="text-xs font-semibold uppercase text-[var(--ink-muted)]">
            Past Mock Interviews ({sessions.length})
          </div>
          {sessions.map((s) => (
            <button
              key={s.id}
              type="button"
              onClick={() => {
                setActiveSessionId(s.id);
                setMessages(s.messages || []);
              }}
              className="surface-subtle flex w-full items-center justify-between p-3 text-left text-xs hover:border-[var(--accent)]"
            >
              <span className="font-semibold text-[var(--ink)]">
                {s.interviewType} — {s.focusTopic}
              </span>
              <span className="text-[var(--ink-muted)]">{s.examName}</span>
            </button>
          ))}
        </section>
      )}
    </div>
  );
}
