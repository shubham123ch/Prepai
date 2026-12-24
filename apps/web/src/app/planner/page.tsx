"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { CalendarDays, CheckCircle2, RotateCcw, Sparkles, Trash2 } from "lucide-react";
import type { RevisionTask, StudyPlan, SyllabusSummary } from "@prepai/shared-types";
import { prepAiClient } from "@/lib/api";
import { useAuth } from "@/lib/auth-context";

export default function PlannerPage() {
  const { user, loading: authLoading } = useAuth();
  const [syllabuses, setSyllabuses] = useState<SyllabusSummary[]>([]);
  const [selectedSyllabusId, setSelectedSyllabusId] = useState("");
  const [days, setDays] = useState(7);
  const [dailyMinutes, setDailyMinutes] = useState(120);
  const [plans, setPlans] = useState<StudyPlan[]>([]);
  const [tasks, setTasks] = useState<RevisionTask[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadAll = useCallback(async () => {
    if (!user) return;
    setError(null);
    try {
      const [sylList, planList, taskList] = await Promise.all([
        prepAiClient.listSyllabuses(),
        prepAiClient.listStudyPlans(),
        prepAiClient.listRevisionTasks(),
      ]);
      setSyllabuses(sylList);
      if (sylList.length > 0 && !selectedSyllabusId) {
        setSelectedSyllabusId(sylList[0].id);
      }
      setPlans(planList);
      setTasks(taskList);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load study planner");
    }
  }, [user, selectedSyllabusId]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const handleGenerate = async () => {
    if (!selectedSyllabusId) return;
    setBusy(true);
    setError(null);
    try {
      await prepAiClient.generateStudyPlan({
        syllabusId: selectedSyllabusId,
        days,
        dailyStudyMinutes: dailyMinutes,
      });
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to generate study plan");
    } finally {
      setBusy(false);
    }
  };

  const handleDeletePlan = async (planId: string) => {
    setBusy(true);
    try {
      await prepAiClient.deleteStudyPlan(planId);
      setPlans((prev) => prev.filter((p) => p.id !== planId));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to delete plan");
    } finally {
      setBusy(false);
    }
  };

  const handleReviewTask = async (taskId: string, quality: number) => {
    setBusy(true);
    try {
      const updated = await prepAiClient.reviewRevisionTask(taskId, quality);
      setTasks((prev) => prev.map((t) => (t.id === taskId ? updated : t)));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to record review");
    } finally {
      setBusy(false);
    }
  };

  if (authLoading) {
    return <div className="surface-card p-6 text-sm text-[var(--ink-muted)]">Checking session…</div>;
  }

  if (!user) {
    return (
      <div className="surface-card space-y-3 p-8">
        <h1 className="font-display text-3xl text-[var(--ink)]">Study Planner</h1>
        <p className="text-[14px] text-[var(--ink-secondary)]">
          Sign in to generate personalized study plans from your uploaded syllabus and manage
          spaced-repetition revisions.
        </p>
        <Link
          href="/auth"
          className="inline-flex items-center rounded-lg bg-[var(--accent)] px-4 py-2 text-[13px] font-medium text-white hover:bg-[var(--accent-hover)]"
        >
          Sign In
        </Link>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-display text-3xl tracking-tight text-[var(--ink)] sm:text-4xl">
          Study Planner &amp; Spaced Repetition
        </h1>
        <p className="mt-1 text-[14.5px] text-[var(--ink-secondary)]">
          Prioritizes weak topics and incomplete syllabus chapters, paired with SM-2 revision
          scheduling.
        </p>
      </div>

      {error && (
        <div className="rounded-xl border border-[var(--warning)]/30 bg-[var(--warning-soft)] p-4 text-[13px] text-[var(--warning)]">
          {error}
        </div>
      )}

      <section className="surface-card space-y-4 p-6">
        <h2 className="text-[15.5px] font-semibold text-[var(--ink)]">
          Generate Grounded Study Plan
        </h2>
        {syllabuses.length === 0 ? (
          <p className="text-[13.5px] text-[var(--ink-secondary)]">
            Upload a syllabus first on{" "}
            <Link href="/syllabus" className="font-medium text-[var(--accent)] underline">
              My Syllabus
            </Link>{" "}
            so your plan uses your real exam topics.
          </p>
        ) : (
          <div className="grid gap-4 sm:grid-cols-4">
            <label className="space-y-1 sm:col-span-2">
              <span className="text-xs font-medium text-[var(--ink-secondary)]">Syllabus</span>
              <select
                value={selectedSyllabusId}
                onChange={(e) => setSelectedSyllabusId(e.target.value)}
                className="w-full rounded-lg border border-[var(--border-strong)] bg-[var(--surface)] px-3 py-2 text-[13.5px] text-[var(--ink)]"
              >
                {syllabuses.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.title} ({s.topicCount} topics)
                  </option>
                ))}
              </select>
            </label>

            <label className="space-y-1">
              <span className="text-xs font-medium text-[var(--ink-secondary)]">Days (1–30)</span>
              <input
                type="number"
                min={1}
                max={30}
                value={days}
                onChange={(e) => setDays(Number(e.target.value) || 7)}
                className="w-full rounded-lg border border-[var(--border-strong)] bg-[var(--surface)] px-3 py-2 text-[13.5px] text-[var(--ink)]"
              />
            </label>

            <label className="space-y-1">
              <span className="text-xs font-medium text-[var(--ink-secondary)]">
                Daily Minutes
              </span>
              <input
                type="number"
                min={30}
                max={720}
                step={15}
                value={dailyMinutes}
                onChange={(e) => setDailyMinutes(Number(e.target.value) || 120)}
                className="w-full rounded-lg border border-[var(--border-strong)] bg-[var(--surface)] px-3 py-2 text-[13.5px] text-[var(--ink)]"
              />
            </label>

            <div className="sm:col-span-4">
              <button
                type="button"
                disabled={busy || !selectedSyllabusId}
                onClick={() => void handleGenerate()}
                className="inline-flex items-center gap-2 rounded-lg bg-[var(--accent)] px-4 py-2 text-[13px] font-medium text-white hover:bg-[var(--accent-hover)] disabled:opacity-50"
              >
                <Sparkles className="h-3.5 w-3.5" />
                <span>{busy ? "Building Plan…" : "Generate Study Plan"}</span>
              </button>
            </div>
          </div>
        )}
      </section>

      <div className="grid gap-6 lg:grid-cols-2">
        <section className="surface-card space-y-4 p-6">
          <div className="flex items-center justify-between">
            <h2 className="flex items-center gap-2 text-[15.5px] font-semibold text-[var(--ink)]">
              <RotateCcw className="h-4 w-4 text-[var(--accent)]" />
              Spaced-Repetition Queue ({tasks.length})
            </h2>
          </div>

          {tasks.length === 0 ? (
            <p className="text-[13.5px] text-[var(--ink-secondary)]">
              Generate a study plan to create SM-2 revision tasks.
            </p>
          ) : (
            <div className="space-y-2.5">
              {tasks.map((task) => (
                <div key={task.id} className="surface-subtle space-y-2 p-3.5">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="truncate text-[13.5px] font-semibold text-[var(--ink)]">
                        {task.topicTitle}
                      </div>
                      <div className="text-xs text-[var(--ink-muted)]">
                        {task.subjectName} · Due {task.dueDate} · Interval {task.intervalDays}d
                      </div>
                    </div>
                    <span
                      className={`inline-flex items-center gap-1 rounded px-2 py-0.5 text-[11px] font-semibold ${
                        task.status === "completed"
                          ? "bg-[var(--success-soft)] text-[var(--success)]"
                          : "bg-[var(--surface)] text-[var(--ink-secondary)]"
                      }`}
                    >
                      {task.status === "completed" && <CheckCircle2 className="h-3 w-3" />}
                      {task.status}
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="text-[11px] text-[var(--ink-muted)]">Recall rating:</span>
                    {[
                      { q: 2, label: "Hard (1d)" },
                      { q: 4, label: "Good" },
                      { q: 5, label: "Easy" },
                    ].map((opt) => (
                      <button
                        key={opt.q}
                        type="button"
                        disabled={busy}
                        onClick={() => void handleReviewTask(task.id, opt.q)}
                        className="rounded-md border border-[var(--border-strong)] bg-[var(--surface)] px-2.5 py-1 text-[11.5px] font-medium text-[var(--ink)] hover:border-[var(--accent)] hover:text-[var(--accent)]"
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>

        <section className="surface-card space-y-4 p-6">
          <h2 className="flex items-center gap-2 text-[15.5px] font-semibold text-[var(--ink)]">
            <CalendarDays className="h-4 w-4 text-[var(--accent)]" />
            Saved Study Plans ({plans.length})
          </h2>

          {plans.length === 0 ? (
            <p className="text-[13.5px] text-[var(--ink-secondary)]">
              No study plans saved yet.
            </p>
          ) : (
            <div className="space-y-4">
              {plans.map((plan) => (
                <div key={plan.id} className="surface-subtle space-y-3 p-4">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="text-[14px] font-semibold text-[var(--ink)]">{plan.title}</div>
                      <div className="text-xs text-[var(--ink-muted)]">
                        {plan.days} days · {plan.dailyStudyMinutes} min/day ·{" "}
                        {plan.weakTopicsPrioritized} weak topics prioritized
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => void handleDeletePlan(plan.id)}
                      aria-label="Delete study plan"
                      className="rounded-md p-1.5 text-[var(--ink-muted)] hover:bg-[var(--surface)] hover:text-[var(--warning)]"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>

                  <div className="space-y-2">
                    {plan.schedule.slice(0, 5).map((day) => (
                      <div
                        key={day.dayNumber}
                        className="rounded-lg border border-[var(--border)] bg-[var(--surface)] p-2.5 text-xs"
                      >
                        <div className="font-semibold text-[var(--ink)]">
                          Day {day.dayNumber} · {day.date}
                        </div>
                        <ul className="mt-1 space-y-1 text-[var(--ink-secondary)]">
                          {day.items.map((item, idx) => (
                            <li key={idx}>
                              • {item.topicTitle} ({item.allocatedMinutes} min · {item.activity})
                            </li>
                          ))}
                        </ul>
                      </div>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
