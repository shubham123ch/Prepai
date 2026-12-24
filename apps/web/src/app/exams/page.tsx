"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { Award, Check, Clock, Globe, Layers, Upload } from "lucide-react";
import type { Exam } from "@prepai/shared-types";
import { prepAiClient } from "@/lib/api";
import { useAuth } from "@/lib/auth-context";

const CATEGORIES = ["All", "SSC", "Banking", "Railways", "State & Civil Services", "Engineering"];

export default function ExamsPage() {
  const { user } = useAuth();
  const [exams, setExams] = useState<Exam[]>([]);
  const [category, setCategory] = useState("All");
  const [selectedExamId, setSelectedExamId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [savingId, setSavingId] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    setLoading(true);
    prepAiClient
      .listExams(category === "All" ? undefined : category)
      .then((list) => {
        if (active) setExams(list);
      })
      .catch(() => {
        if (active) setExams([]);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [category]);

  useEffect(() => {
    if (!user) return;
    prepAiClient
      .getMe()
      .then((profile) => setSelectedExamId(profile.targetExamId ?? null))
      .catch(() => {});
  }, [user]);

  const handleSelectTarget = async (exam: Exam) => {
    setMessage(null);
    if (!user) {
      setMessage("Sign in to save your target examination.");
      return;
    }
    setSavingId(exam.id);
    try {
      await prepAiClient.updateMe({ targetExamId: exam.name });
      setSelectedExamId(exam.name);
      setMessage(`${exam.name} saved as your target examination.`);
    } catch {
      setMessage("Could not update target examination.");
    } finally {
      setSavingId(null);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="font-display text-3xl text-[var(--ink)] sm:text-4xl">
            Competitive Examinations
          </h1>
          <p className="mt-1 max-w-2xl text-[14.5px] text-[var(--ink-secondary)]">
            Reference exam patterns with marks distribution, negative marking, stages, and
            supported languages. You can also upload a custom syllabus for any exam.
          </p>
        </div>
        <Link
          href="/syllabus"
          className="inline-flex w-fit items-center gap-2 rounded-lg bg-[var(--accent)] px-4 py-2 text-[13px] font-medium text-white hover:bg-[var(--accent-hover)]"
        >
          <Upload className="h-4 w-4" />
          <span>Upload Custom Syllabus</span>
        </Link>
      </div>

      {/* Category Filter */}
      <div className="flex flex-wrap gap-2">
        {CATEGORIES.map((cat) => (
          <button
            key={cat}
            type="button"
            aria-pressed={category === cat}
            onClick={() => setCategory(cat)}
            className={`rounded-lg border px-3 py-1.5 text-[12.5px] font-medium ${
              category === cat
                ? "border-[var(--accent)] bg-[var(--accent)] text-white"
                : "border-[var(--border)] bg-[var(--surface)] text-[var(--ink-secondary)] hover:text-[var(--ink)]"
            }`}
          >
            {cat}
          </button>
        ))}
      </div>

      {message && (
        <div className="rounded-lg border border-[var(--border-strong)] bg-[var(--surface)] px-4 py-2.5 text-[13px] text-[var(--ink)]">
          {message}
        </div>
      )}

      {loading ? (
        <p className="text-[14px] text-[var(--ink-muted)]">Loading examinations...</p>
      ) : exams.length === 0 ? (
        <div className="surface-card p-8 text-center">
          <Award className="mx-auto h-7 w-7 text-[var(--ink-muted)]" />
          <h2 className="mt-3 text-[15px] font-semibold text-[var(--ink)]">
            No examinations found
          </h2>
          <p className="mt-1 text-[13px] text-[var(--ink-secondary)]">
            Run the reference catalog seed command (`python -m app.examinations.seed`) or pick
            another category.
          </p>
        </div>
      ) : (
        <div className="grid gap-4 md:grid-cols-2">
          {exams.map((exam) => {
            const isTarget = selectedExamId === exam.name || selectedExamId === exam.id;
            return (
              <article key={exam.id} className="surface-card flex flex-col justify-between p-5">
                <div>
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <span className="inline-flex rounded bg-[var(--accent-soft)] px-2 py-0.5 text-[11px] font-semibold text-[var(--accent)]">
                        {exam.category}
                      </span>
                      <h2 className="mt-2 text-[17px] font-semibold text-[var(--ink)]">
                        {exam.name}
                      </h2>
                      <p className="text-[12.5px] text-[var(--ink-muted)]">
                        {exam.conductingAuthority}
                      </p>
                    </div>
                    <span className="shrink-0 rounded-md border border-[var(--border)] bg-[var(--canvas)] px-2 py-1 text-[11px] font-medium capitalize text-[var(--ink-secondary)]">
                      {exam.difficulty}
                    </span>
                  </div>

                  {exam.pattern && (
                    <p className="mt-3 text-[13px] leading-relaxed text-[var(--ink-secondary)]">
                      {exam.pattern}
                    </p>
                  )}

                  <dl className="mt-4 grid grid-cols-3 gap-2 rounded-lg bg-[var(--canvas)] p-3 text-[12px]">
                    <div>
                      <dt className="text-[var(--ink-muted)]">Marks</dt>
                      <dd className="font-semibold text-[var(--ink)]">{exam.totalMarks}</dd>
                    </div>
                    <div>
                      <dt className="text-[var(--ink-muted)]">Negative</dt>
                      <dd className="font-semibold text-[var(--ink)]">-{exam.negativeMarking}</dd>
                    </div>
                    <div>
                      <dt className="flex items-center gap-1 text-[var(--ink-muted)]">
                        <Clock className="h-3 w-3" /> Duration
                      </dt>
                      <dd className="font-semibold text-[var(--ink)]">{exam.durationMinutes}m</dd>
                    </div>
                  </dl>

                  {exam.subjects.length > 0 && (
                    <div className="mt-3 flex flex-wrap gap-1.5">
                      {exam.subjects.slice(0, 5).map((subj) => (
                        <span
                          key={subj}
                          className="rounded border border-[var(--border)] bg-[var(--surface)] px-2 py-0.5 text-[11px] text-[var(--ink-secondary)]"
                        >
                          {subj}
                        </span>
                      ))}
                      {exam.subjects.length > 5 && (
                        <span className="px-1 py-0.5 text-[11px] text-[var(--ink-muted)]">
                          +{exam.subjects.length - 5} more
                        </span>
                      )}
                    </div>
                  )}
                </div>

                <div className="mt-5 flex items-center justify-between border-t border-[var(--border)] pt-3">
                  <span className="inline-flex items-center gap-1.5 text-[11.5px] text-[var(--ink-muted)]">
                    <Globe className="h-3.5 w-3.5" />
                    <span>{exam.languages.join(", ").toUpperCase()}</span>
                    <Layers className="ml-2 h-3.5 w-3.5" />
                    <span>{exam.stages.length || 1} stage(s)</span>
                  </span>
                  <button
                    type="button"
                    disabled={savingId === exam.id || isTarget}
                    onClick={() => handleSelectTarget(exam)}
                    className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-[12.5px] font-medium ${
                      isTarget
                        ? "bg-[var(--success-soft)] text-[var(--success)]"
                        : "border border-[var(--border-strong)] bg-[var(--surface)] text-[var(--ink)] hover:border-[var(--accent)] hover:text-[var(--accent)]"
                    }`}
                  >
                    {isTarget && <Check className="h-3.5 w-3.5" />}
                    <span>
                      {isTarget ? "Selected" : savingId === exam.id ? "Saving..." : "Set Target"}
                    </span>
                  </button>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
