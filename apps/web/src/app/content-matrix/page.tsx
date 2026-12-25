"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { CheckCircle2, FileText, HelpCircle, Sparkles } from "lucide-react";
import { AiKeyBar } from "@/components/AiKeyBar";
import { useAuth } from "@/lib/auth-context";
import { studioRequest } from "@/lib/studio-api";

interface CoverageRow {
  syllabusId: string;
  syllabusTitle: string;
  subjectName: string;
  topicId: string;
  topicTitle: string;
  subtopics: string[];
  notesCount: number;
  questionCount: number;
}

interface CoverageData {
  totalTopics: number;
  coveredWithNotes: number;
  coveredWithQuestions: number;
  totalNotesSaved: number;
  totalQuestionsSaved: number;
  rows: CoverageRow[];
}

export default function ContentMatrixPage() {
  const { user, loading: authLoading } = useAuth();
  const [data, setData] = useState<CoverageData | null>(null);
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!user) return;
    setError(null);
    try {
      const res = await studioRequest<CoverageData>("/coverage");
      setData(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load coverage matrix");
    }
  }, [user]);

  useEffect(() => {
    void load();
  }, [load]);

  const generateNotes = async (row: CoverageRow) => {
    setBusyKey(`n-${row.topicId}`);
    setError(null);
    setMessage(null);
    try {
      await studioRequest("/notes/generate", {
        method: "POST",
        body: JSON.stringify({
          syllabusId: row.syllabusId,
          topicId: row.topicId,
          examName: row.syllabusTitle,
          subjectName: row.subjectName,
          topicTitle: row.topicTitle,
          subtopics: row.subtopics,
          language: "en",
          mode: "exam",
        }),
      });
      setMessage(`Generated 16-section notes for "${row.topicTitle}".`);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to generate notes");
    } finally {
      setBusyKey(null);
    }
  };

  const generateQuestions = async (row: CoverageRow) => {
    setBusyKey(`q-${row.topicId}`);
    setError(null);
    setMessage(null);
    try {
      await studioRequest("/questions/generate", {
        method: "POST",
        body: JSON.stringify({
          syllabusId: row.syllabusId,
          topicId: row.topicId,
          examName: row.syllabusTitle,
          subjectName: row.subjectName,
          topicTitle: row.topicTitle,
          questionTypes: ["single_mcq", "assertion_reason", "statement"],
          difficulty: "Moderate",
          count: 5,
          language: "en",
        }),
      });
      setMessage(`Added 5 exam questions for "${row.topicTitle}" to your Question Bank.`);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to generate questions");
    } finally {
      setBusyKey(null);
    }
  };

  if (authLoading) return <div className="surface-card p-6 text-sm">Checking session…</div>;
  if (!user) {
    return (
      <div className="surface-card space-y-3 p-8">
        <h1 className="font-display text-3xl text-[var(--ink)]">Content Coverage Matrix</h1>
        <p className="text-[14px] text-[var(--ink-secondary)]">
          Sign in to see syllabus coverage and auto-generate notes and questions topic by topic.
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
          Content Coverage Matrix
        </h1>
        <p className="mt-1 text-[14.5px] text-[var(--ink-secondary)]">
          See which syllabus topics have 16-section Concept Notes and Question Bank drills, and
          build missing content in one click.
        </p>
      </div>

      <AiKeyBar />

      {error && (
        <div className="rounded-xl border border-[var(--warning)]/30 bg-[var(--warning-soft)] p-3.5 text-[13px] text-[var(--warning)]">
          {error}
        </div>
      )}
      {message && (
        <div className="rounded-xl border border-[var(--success)]/30 bg-[var(--success-soft)] p-3.5 text-[13px] text-[var(--success)]">
          {message}
        </div>
      )}

      {data && (
        <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
          <div className="surface-card p-4">
            <div className="text-xs text-[var(--ink-muted)]">Total Syllabus Topics</div>
            <div className="mt-1 text-2xl font-semibold">{data.totalTopics}</div>
          </div>
          <div className="surface-card p-4">
            <div className="text-xs text-[var(--ink-muted)]">Topics with Notes</div>
            <div className="mt-1 text-2xl font-semibold text-[var(--accent)]">
              {data.coveredWithNotes}
            </div>
          </div>
          <div className="surface-card p-4">
            <div className="text-xs text-[var(--ink-muted)]">Topics with Questions</div>
            <div className="mt-1 text-2xl font-semibold text-[var(--accent)]">
              {data.coveredWithQuestions}
            </div>
          </div>
          <div className="surface-card p-4">
            <div className="text-xs text-[var(--ink-muted)]">Saved Notes / Questions</div>
            <div className="mt-1 text-2xl font-semibold">
              {data.totalNotesSaved} / {data.totalQuestionsSaved}
            </div>
          </div>
        </div>
      )}

      <section className="surface-card overflow-x-auto p-5">
        {!data || data.rows.length === 0 ? (
          <div className="space-y-2 py-4 text-sm text-[var(--ink-secondary)]">
            <p>
              No syllabus topics found yet. Upload a syllabus on{" "}
              <Link href="/syllabus" className="font-medium text-[var(--accent)] underline">
                My Syllabus
              </Link>{" "}
              or create notes/questions directly on{" "}
              <Link href="/notes" className="font-medium text-[var(--accent)] underline">
                Concept Notes
              </Link>{" "}
              and{" "}
              <Link href="/question-bank" className="font-medium text-[var(--accent)] underline">
                Question Bank
              </Link>
              .
            </p>
          </div>
        ) : (
          <table className="w-full min-w-[680px] text-left text-[13px]">
            <thead>
              <tr className="border-b border-[var(--border)] text-xs text-[var(--ink-muted)]">
                <th className="py-2.5 pr-3 font-medium">Topic</th>
                <th className="py-2.5 pr-3 font-medium">Subject</th>
                <th className="py-2.5 pr-3 font-medium">Notes</th>
                <th className="py-2.5 pr-3 font-medium">Questions</th>
                <th className="py-2.5 font-medium">Quick Build</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border)]">
              {data.rows.map((row) => (
                <tr key={`${row.syllabusId}-${row.topicId}`}>
                  <td className="py-3 pr-3 font-medium text-[var(--ink)]">{row.topicTitle}</td>
                  <td className="py-3 pr-3 text-[var(--ink-secondary)]">{row.subjectName}</td>
                  <td className="py-3 pr-3">
                    {row.notesCount > 0 ? (
                      <span className="inline-flex items-center gap-1 rounded bg-[var(--success-soft)] px-2 py-0.5 text-xs font-medium text-[var(--success)]">
                        <CheckCircle2 className="h-3 w-3" /> {row.notesCount}
                      </span>
                    ) : (
                      <span className="text-xs text-[var(--ink-muted)]">Missing</span>
                    )}
                  </td>
                  <td className="py-3 pr-3">
                    {row.questionCount > 0 ? (
                      <span className="inline-flex items-center gap-1 rounded bg-[var(--accent-soft)] px-2 py-0.5 text-xs font-medium text-[var(--accent)]">
                        {row.questionCount} Qs
                      </span>
                    ) : (
                      <span className="text-xs text-[var(--ink-muted)]">0</span>
                    )}
                  </td>
                  <td className="py-3">
                    <div className="flex flex-wrap gap-1.5">
                      <button
                        type="button"
                        disabled={busyKey !== null}
                        onClick={() => void generateNotes(row)}
                        className="inline-flex items-center gap-1 rounded-md border border-[var(--border-strong)] bg-[var(--surface)] px-2.5 py-1 text-xs font-medium hover:border-[var(--accent)] disabled:opacity-50"
                      >
                        <FileText className="h-3 w-3" />
                        {busyKey === `n-${row.topicId}` ? "Generating…" : "Notes"}
                      </button>
                      <button
                        type="button"
                        disabled={busyKey !== null}
                        onClick={() => void generateQuestions(row)}
                        className="inline-flex items-center gap-1 rounded-md border border-[var(--border-strong)] bg-[var(--surface)] px-2.5 py-1 text-xs font-medium hover:border-[var(--accent)] disabled:opacity-50"
                      >
                        <HelpCircle className="h-3 w-3" />
                        {busyKey === `q-${row.topicId}` ? "Generating…" : "+5 Qs"}
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>
      <div className="flex items-center gap-2 text-xs text-[var(--ink-muted)]">
        <Sparkles className="h-3.5 w-3.5" />
        <span>All generated notes and questions are persisted directly to Firestore.</span>
      </div>
    </div>
  );
}
