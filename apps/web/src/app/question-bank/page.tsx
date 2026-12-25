"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { Eye, EyeOff, Sparkles, Trash2 } from "lucide-react";
import { AiKeyBar } from "@/components/AiKeyBar";
import { useAuth } from "@/lib/auth-context";
import { QUESTION_TYPE_OPTIONS, studioRequest } from "@/lib/studio-api";

interface QuestionBankItem {
  id: string;
  examName: string;
  subjectName: string;
  topicTitle: string;
  questionType: string;
  difficulty: string;
  stem: string;
  options: string[];
  correctAnswer: string;
  explanation: string;
  distractorAnalysis: string;
  conceptRef: string;
  sourceType: "ai_practice" | "pyq_extracted";
  pyqYear?: string;
}

export default function QuestionBankPage() {
  const { user, loading: authLoading } = useAuth();
  const [items, setItems] = useState<QuestionBankItem[]>([]);
  const [revealed, setRevealed] = useState<Record<string, boolean>>({});
  const [filterSource, setFilterSource] = useState<"all" | "ai_practice" | "pyq_extracted">("all");
  const [examName, setExamName] = useState("SSC CGL / UPSC");
  const [subjectName, setSubjectName] = useState("Polity");
  const [topicTitle, setTopicTitle] = useState("");
  const [difficulty, setDifficulty] = useState<"Easy" | "Moderate" | "Difficult" | "Advanced">("Moderate");
  const [count, setCount] = useState(5);
  const [language, setLanguage] = useState<"en" | "hi" | "hinglish">("en");
  const [selectedTypes, setSelectedTypes] = useState<string[]>([
    "single_mcq",
    "assertion_reason",
    "statement",
  ]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!user) return;
    try {
      const list = await studioRequest<QuestionBankItem[]>("/questions");
      setItems(list);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load Question Bank");
    }
  }, [user]);

  useEffect(() => {
    void load();
  }, [load]);

  const toggleType = (val: string) => {
    setSelectedTypes((prev) =>
      prev.includes(val) ? prev.filter((t) => t !== val) : [...prev, val]
    );
  };

  const handleGenerate = async () => {
    if (!topicTitle.trim()) return;
    setBusy(true);
    setError(null);
    try {
      const res = await studioRequest<{ questions: QuestionBankItem[] }>("/questions/generate", {
        method: "POST",
        body: JSON.stringify({
          examName: examName.trim(),
          subjectName: subjectName.trim(),
          topicTitle: topicTitle.trim(),
          questionTypes: selectedTypes.length > 0 ? selectedTypes : ["single_mcq"],
          difficulty,
          count,
          language,
        }),
      });
      setItems((prev) => [...res.questions, ...prev]);
      setTopicTitle("");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Question generation failed");
    } finally {
      setBusy(false);
    }
  };

  const handleDelete = async (id: string) => {
    try {
      await studioRequest(`/questions/${id}`, { method: "DELETE" });
      setItems((prev) => prev.filter((q) => q.id !== id));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Delete failed");
    }
  };

  const filtered = items.filter((q) => filterSource === "all" || q.sourceType === filterSource);

  if (authLoading) return <div className="surface-card p-6 text-sm">Checking session…</div>;
  if (!user) {
    return (
      <div className="surface-card space-y-3 p-8">
        <h1 className="font-display text-3xl text-[var(--ink)]">Question Bank</h1>
        <p className="text-[14px] text-[var(--ink-secondary)]">
          Sign in to generate and manage all 10 competitive exam question types with distractor
          analysis.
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
          Question Bank Manager
        </h1>
        <p className="mt-1 text-[14.5px] text-[var(--ink-secondary)]">
          Generate Single MCQ, Multi-Correct, Assertion-Reason, Statement-Based, Match, Sequence,
          Numerical, Scenario &amp; Application questions with full distractor analysis.
        </p>
      </div>

      <AiKeyBar />

      {error && (
        <div className="rounded-xl border border-[var(--warning)]/30 bg-[var(--warning-soft)] p-3.5 text-[13px] text-[var(--warning)]">
          {error}
        </div>
      )}

      <section className="surface-card space-y-4 p-5">
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
          <input value={examName} onChange={(e) => setExamName(e.target.value)} placeholder="Exam" className="rounded-lg border border-[var(--border-strong)] px-3 py-2 text-[13px]" />
          <input value={subjectName} onChange={(e) => setSubjectName(e.target.value)} placeholder="Subject" className="rounded-lg border border-[var(--border-strong)] px-3 py-2 text-[13px]" />
          <input value={topicTitle} onChange={(e) => setTopicTitle(e.target.value)} placeholder="Topic (required)" className="rounded-lg border border-[var(--border-strong)] px-3 py-2 text-[13px]" />
          <select value={difficulty} onChange={(e) => setDifficulty(e.target.value as typeof difficulty)} className="rounded-lg border border-[var(--border-strong)] px-3 py-2 text-[13px]">
            <option value="Easy">Easy</option>
            <option value="Moderate">Moderate</option>
            <option value="Difficult">Difficult</option>
            <option value="Advanced">Advanced</option>
          </select>
          <div className="flex gap-2">
            <input type="number" min={1} max={20} value={count} onChange={(e) => setCount(Number(e.target.value) || 5)} className="w-20 rounded-lg border border-[var(--border-strong)] px-3 py-2 text-[13px]" />
            <select value={language} onChange={(e) => setLanguage(e.target.value as typeof language)} className="flex-1 rounded-lg border border-[var(--border-strong)] px-2 py-2 text-[13px]">
              <option value="en">EN</option>
              <option value="hi">HI</option>
              <option value="hinglish">Hinglish</option>
            </select>
          </div>
        </div>

        <div className="flex flex-wrap gap-1.5">
          {QUESTION_TYPE_OPTIONS.map((opt) => {
            const active = selectedTypes.includes(opt.value);
            return (
              <button
                key={opt.value}
                type="button"
                onClick={() => toggleType(opt.value)}
                className={`rounded-md border px-2.5 py-1 text-xs font-medium ${
                  active
                    ? "border-[var(--accent)] bg-[var(--accent)] text-white"
                    : "border-[var(--border-strong)] bg-[var(--surface)] text-[var(--ink-secondary)]"
                }`}
              >
                {opt.label}
              </button>
            );
          })}
        </div>

        <button
          type="button"
          disabled={busy || !topicTitle.trim()}
          onClick={() => void handleGenerate()}
          className="inline-flex items-center gap-2 rounded-lg bg-[var(--accent)] px-4 py-2 text-[13px] font-medium text-white hover:bg-[var(--accent-hover)] disabled:opacity-50"
        >
          <Sparkles className="h-3.5 w-3.5" />
          <span>{busy ? "Generating questions…" : `Generate ${count} Questions`}</span>
        </button>
      </section>

      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex gap-1.5">
          {(["all", "ai_practice", "pyq_extracted"] as const).map((src) => (
            <button
              key={src}
              type="button"
              onClick={() => setFilterSource(src)}
              className={`rounded-md px-3 py-1.5 text-xs font-medium ${
                filterSource === src
                  ? "bg-[var(--accent-soft)] text-[var(--accent)]"
                  : "bg-[var(--surface)] text-[var(--ink-secondary)] border border-[var(--border)]"
              }`}
            >
              {src === "all" ? `All (${items.length})` : src === "ai_practice" ? "AI Practice" : "PYQ Extracted"}
            </button>
          ))}
        </div>
      </div>

      <div className="space-y-3">
        {filtered.length === 0 ? (
          <div className="surface-card p-6 text-sm text-[var(--ink-muted)]">
            No questions match this filter yet. Generate questions above or extract them on{" "}
            <Link href="/pyq" className="text-[var(--accent)] underline">
              PYQ Analyzer
            </Link>
            .
          </div>
        ) : (
          filtered.map((q, idx) => {
            const isOpen = Boolean(revealed[q.id]);
            return (
              <article key={q.id} className="surface-card space-y-3 p-5">
                <div className="flex items-start justify-between gap-3">
                  <div className="flex flex-wrap items-center gap-1.5 text-[11px] font-semibold">
                    <span className="rounded bg-[var(--accent-soft)] px-2 py-0.5 text-[var(--accent)]">
                      {q.questionType.replace("_", " ")}
                    </span>
                    <span className="rounded bg-[var(--surface-subtle)] px-2 py-0.5 text-[var(--ink-secondary)]">
                      {q.difficulty}
                    </span>
                    <span className="rounded bg-[var(--surface-subtle)] px-2 py-0.5 text-[var(--ink-muted)]">
                      {q.sourceType === "pyq_extracted" ? `PYQ ${q.pyqYear || ""}` : "AI Practice"}
                    </span>
                    <span className="text-[var(--ink-muted)]">{q.topicTitle}</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => void handleDelete(q.id)}
                    className="text-[var(--ink-muted)] hover:text-[var(--warning)]"
                    aria-label="Delete question"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>

                <p className="whitespace-pre-wrap text-[14px] font-medium text-[var(--ink)]">
                  Q{idx + 1}. {q.stem}
                </p>

                {q.options?.length > 0 && (
                  <ul className="grid gap-1.5 sm:grid-cols-2">
                    {q.options.map((opt, i) => (
                      <li
                        key={i}
                        className={`rounded-lg border px-3 py-2 text-[13px] ${
                          isOpen && opt === q.correctAnswer
                            ? "border-[var(--success)] bg-[var(--success-soft)] font-medium text-[var(--success)]"
                            : "border-[var(--border)] bg-[var(--canvas)] text-[var(--ink-secondary)]"
                        }`}
                      >
                        {String.fromCharCode(65 + i)}. {opt}
                      </li>
                    ))}
                  </ul>
                )}

                <button
                  type="button"
                  onClick={() => setRevealed((p) => ({ ...p, [q.id]: !p[q.id] }))}
                  className="inline-flex items-center gap-1.5 text-xs font-semibold text-[var(--accent)]"
                >
                  {isOpen ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                  {isOpen ? "Hide Solution & Distractor Analysis" : "Reveal Answer & Distractor Analysis"}
                </button>

                {isOpen && (
                  <div className="surface-subtle space-y-2 p-3.5 text-[13px]">
                    <div>
                      <strong>Correct Answer:</strong> {q.correctAnswer}
                    </div>
                    <div>
                      <strong>Explanation:</strong> {q.explanation}
                    </div>
                    {q.distractorAnalysis && (
                      <div>
                        <strong>Distractor Analysis:</strong> {q.distractorAnalysis}
                      </div>
                    )}
                    <div className="text-xs text-[var(--ink-muted)]">
                      Concept Tested: {q.conceptRef}
                    </div>
                  </div>
                )}
              </article>
            );
          })
        )}
      </div>
    </div>
  );
}
