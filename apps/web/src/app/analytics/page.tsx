"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { AlertTriangle, BarChart3, CheckCircle2, Clock, Sparkles, Target } from "lucide-react";
import type { AnalyticsSummary } from "@prepai/shared-types";
import { prepAiClient } from "@/lib/api";
import { useAuth } from "@/lib/auth-context";

export default function AnalyticsPage() {
  const { user, loading: authLoading } = useAuth();
  const [data, setData] = useState<AnalyticsSummary | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!user) return;
    let active = true;
    setLoading(true);
    setError(null);
    prepAiClient
      .getAnalytics()
      .then((res) => {
        if (active) setData(res);
      })
      .catch((err) => {
        if (active) setError(err instanceof Error ? err.message : "Failed to load analytics");
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [user]);

  if (authLoading) {
    return <div className="surface-card p-6 text-sm text-[var(--ink-muted)]">Checking session…</div>;
  }

  if (!user) {
    return (
      <div className="surface-card space-y-3 p-8">
        <h1 className="font-display text-3xl text-[var(--ink)]">Progress Analytics</h1>
        <p className="text-[14px] text-[var(--ink-secondary)]">
          Sign in to view your real quiz accuracy trends, subject-wise breakdowns, and weak-topic
          alerts.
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
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-3xl tracking-tight text-[var(--ink)] sm:text-4xl">
            Progress Analytics
          </h1>
          <p className="mt-1 text-[14.5px] text-[var(--ink-secondary)]">
            Computed directly from your completed quizzes, mock tests, and spaced-repetition
            reviews.
          </p>
        </div>
        <Link
          href="/planner"
          className="inline-flex items-center gap-1.5 rounded-lg bg-[var(--accent)] px-3.5 py-2 text-[13px] font-medium text-white hover:bg-[var(--accent-hover)]"
        >
          <Sparkles className="h-3.5 w-3.5" />
          <span>Build Study Plan</span>
        </Link>
      </div>

      {error && (
        <div className="rounded-xl border border-[var(--warning)]/30 bg-[var(--warning-soft)] p-4 text-[13px] text-[var(--warning)]">
          {error}
        </div>
      )}

      {loading && (
        <div className="surface-card p-6 text-sm text-[var(--ink-muted)]">
          Aggregating your study metrics…
        </div>
      )}

      {data && !data.hasData && (
        <section className="surface-card space-y-3 p-8">
          <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-[var(--surface-subtle)] text-[var(--accent)]">
            <BarChart3 className="h-5 w-5" />
          </div>
          <h2 className="text-[16px] font-semibold text-[var(--ink)]">No study activity yet</h2>
          <p className="max-w-xl text-[14px] text-[var(--ink-secondary)]">
            PrepAI never fabricates scores or accuracy charts. Upload a syllabus and complete a
            practice quiz or mock test to unlock real weak-topic detection and trends.
          </p>
          <div className="flex flex-wrap gap-2.5 pt-1">
            <Link
              href="/syllabus"
              className="rounded-lg bg-[var(--accent)] px-4 py-2 text-[13px] font-medium text-white hover:bg-[var(--accent-hover)]"
            >
              Upload Syllabus
            </Link>
            <Link
              href="/quizzes"
              className="rounded-lg border border-[var(--border-strong)] bg-[var(--surface)] px-4 py-2 text-[13px] font-medium text-[var(--ink)] hover:border-[var(--accent)]"
            >
              Practice Quizzes
            </Link>
          </div>
        </section>
      )}

      {data && data.hasData && (
        <>
          <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
            <div className="surface-card p-5">
              <div className="flex items-center gap-2 text-xs font-medium text-[var(--ink-muted)]">
                <Target className="h-3.5 w-3.5 text-[var(--accent)]" />
                Average Accuracy
              </div>
              <div className="mt-2 text-2xl font-semibold text-[var(--ink)]">
                {data.averageAccuracyPercent !== null ? `${data.averageAccuracyPercent}%` : "—"}
              </div>
              <div className="mt-0.5 text-xs text-[var(--ink-muted)]">
                Across {data.totalAttempts} attempts
              </div>
            </div>

            <div className="surface-card p-5">
              <div className="flex items-center gap-2 text-xs font-medium text-[var(--ink-muted)]">
                <Clock className="h-3.5 w-3.5 text-[var(--accent)]" />
                Quiz Time Logged
              </div>
              <div className="mt-2 text-2xl font-semibold text-[var(--ink)]">
                {Math.round(data.totalTimeSpentSeconds / 60)} min
              </div>
              <div className="mt-0.5 text-xs text-[var(--ink-muted)]">
                {data.syllabusesCount} active syllabuses
              </div>
            </div>

            <div className="surface-card p-5">
              <div className="flex items-center gap-2 text-xs font-medium text-[var(--ink-muted)]">
                <AlertTriangle className="h-3.5 w-3.5 text-[var(--warning)]" />
                Weak Topics
              </div>
              <div className="mt-2 text-2xl font-semibold text-[var(--ink)]">
                {data.weakTopics.length}
              </div>
              <div className="mt-0.5 text-xs text-[var(--ink-muted)]">Below 65% accuracy</div>
            </div>

            <div className="surface-card p-5">
              <div className="flex items-center gap-2 text-xs font-medium text-[var(--ink-muted)]">
                <CheckCircle2 className="h-3.5 w-3.5 text-[var(--success)]" />
                Revisions Done
              </div>
              <div className="mt-2 text-2xl font-semibold text-[var(--ink)]">
                {data.completedRevisionsCount}
              </div>
              <div className="mt-0.5 text-xs text-[var(--ink-muted)]">
                {data.pendingRevisionsCount} pending due
              </div>
            </div>
          </div>

          <div className="grid gap-6 lg:grid-cols-2">
            <section className="surface-card space-y-4 p-6">
              <h2 className="text-[15.5px] font-semibold text-[var(--ink)]">
                Weak-Topic Detection (&lt; 65% Accuracy)
              </h2>
              {data.weakTopics.length === 0 ? (
                <p className="text-[13.5px] text-[var(--ink-secondary)]">
                  No weak topics detected yet. Keep practicing to monitor accuracy per topic.
                </p>
              ) : (
                <div className="space-y-2.5">
                  {data.weakTopics.map((wt) => (
                    <div
                      key={`${wt.topicId}-${wt.topicTitle}`}
                      className="surface-subtle flex items-center justify-between gap-3 p-3.5"
                    >
                      <div className="min-w-0">
                        <div className="truncate text-[13.5px] font-semibold text-[var(--ink)]">
                          {wt.topicTitle}
                        </div>
                        <div className="text-xs text-[var(--ink-muted)]">
                          {wt.subjectName} · {wt.correct}/{wt.total} correct
                        </div>
                      </div>
                      <span className="shrink-0 rounded-md bg-[var(--warning-soft)] px-2.5 py-1 text-xs font-semibold text-[var(--warning)]">
                        {wt.accuracyPercent}%
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </section>

            <section className="surface-card space-y-4 p-6">
              <h2 className="text-[15.5px] font-semibold text-[var(--ink)]">
                Subject-Wise Performance
              </h2>
              {data.subjectPerformance.length === 0 ? (
                <p className="text-[13.5px] text-[var(--ink-secondary)]">
                  Complete a quiz to view subject accuracy breakdowns.
                </p>
              ) : (
                <div className="space-y-3">
                  {data.subjectPerformance.map((sp) => (
                    <div key={sp.subjectName} className="space-y-1.5">
                      <div className="flex items-center justify-between text-[13px]">
                        <span className="font-medium text-[var(--ink)]">{sp.subjectName}</span>
                        <span className="text-[var(--ink-secondary)]">
                          {sp.accuracyPercent}% ({sp.correct}/{sp.total})
                        </span>
                      </div>
                      <div className="h-2 w-full overflow-hidden rounded-full bg-[var(--surface-subtle)]">
                        <div
                          className="h-full rounded-full bg-[var(--accent)]"
                          style={{ width: `${Math.min(100, Math.max(4, sp.accuracyPercent))}%` }}
                        />
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </section>
          </div>
        </>
      )}
    </div>
  );
}
