"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import {
  ArrowRight,
  Award,
  BookOpen,
  CheckCircle2,
  Clock,
  Globe,
  LogIn,
  Mic,
  ShieldCheck,
  Target,
} from "lucide-react";
import type {
  AppMetaResponse,
  DashboardSummary,
  LanguageMode,
} from "@prepai/shared-types";
import { prepAiClient } from "@/lib/api";
import { useAuth } from "@/lib/auth-context";

export default function DashboardPage() {
  const { user } = useAuth();
  const [meta, setMeta] = useState<AppMetaResponse | null>(null);
  const [dashboard, setDashboard] = useState<DashboardSummary | null>(null);
  const [apiError, setApiError] = useState<string | null>(null);
  const [preferredLanguage, setPreferredLanguage] = useState<LanguageMode>("en");

  useEffect(() => {
    let active = true;
    prepAiClient
      .getMeta()
      .then((data) => {
        if (active) {
          setMeta(data);
          setApiError(null);
        }
      })
      .catch(() => {
        if (active) {
          setApiError("Unable to reach the local backend service.");
        }
      });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (!user) {
      setDashboard(null);
      return;
    }
    let active = true;
    prepAiClient
      .getDashboard()
      .then((data) => {
        if (!active) return;
        setDashboard(data);
        if (data.profile?.preferredLanguage) {
          setPreferredLanguage(data.profile.preferredLanguage);
        }
      })
      .catch(() => {
        if (active) setDashboard(null);
      });
    return () => {
      active = false;
    };
  }, [user]);

  const handleLanguageChange = async (code: LanguageMode) => {
    setPreferredLanguage(code);
    if (user) {
      await prepAiClient.updateMe({ preferredLanguage: code }).catch(() => {});
    }
  };

  const kpiSlots = [
    {
      label: "Target Examination",
      value: dashboard?.selectedExamName || "Not selected",
      detail: user
        ? dashboard?.selectedExamName
          ? "Saved in your profile"
          : "Set in Profile & Settings"
        : "Sign in to save your exam",
      icon: Award,
    },
    {
      label: "Syllabus Completion",
      value:
        dashboard?.overallCompletionPercent != null
          ? `${dashboard.overallCompletionPercent}%`
          : "—",
      detail: "Populates after syllabus upload (Phase 3)",
      icon: Target,
    },
    {
      label: "Daily Study Target",
      value:
        dashboard?.profile?.dailyStudyMinutes != null
          ? `${dashboard.profile.dailyStudyMinutes} min`
          : "—",
      detail:
        dashboard?.studyMinutesToday != null
          ? `${dashboard.studyMinutesToday} min logged today`
          : "Sign in to configure goal",
      icon: Clock,
    },
    {
      label: "Active Streak",
      value:
        dashboard?.learningStreakDays != null ? `${dashboard.learningStreakDays}d` : "—",
      detail: "Calculated from saved sessions",
      icon: CheckCircle2,
    },
  ];

  const onboardingSteps = [
    {
      step: "01",
      title: user ? "Profile connected" : "Create your study account",
      description: user
        ? `Signed in as ${user.email}. Update target exam, study language, and daily goal anytime.`
        : "Register with email or Google so preferences, syllabus progress, and quiz results persist securely.",
      href: user ? "/settings" : "/auth",
      cta: user ? "Manage Profile" : "Sign In / Register",
      phase: user ? "Ready" : "Phase 2",
    },
    {
      step: "02",
      title: "Select your competitive exam & upload syllabus",
      description:
        "Support for SSC, Banking, Railways, State PSC, Teaching, Engineering, or custom syllabuses via PDF, DOCX, PPTX, TXT, or scans.",
      href: "/syllabus",
      cta: "Open Syllabus",
      phase: "Phase 3",
    },
    {
      step: "03",
      title: "Practice & converse in Hindi, English, or Hinglish",
      description:
        "Generate grounded revision notes, attempt timed mock tests with negative marking, and launch the privacy-first voice tutor.",
      href: "/voice",
      cta: "Preview Voice Tutor",
      phase: "Phase 5–7",
    },
  ];

  return (
    <div className="space-y-8">
      <section className="flex flex-col gap-5 sm:flex-row sm:items-end sm:justify-between">
        <div className="space-y-2">
          <h1 className="font-display text-4xl font-normal tracking-tight text-[var(--ink)] sm:text-[44px] sm:leading-[1.08]">
            {user ? (
              <>
                Welcome back,{" "}
                <span className="italic text-[var(--accent)]">
                  {dashboard?.profile?.displayName || user.displayName || user.email?.split("@")[0]}
                </span>
                .
              </>
            ) : (
              <>
                A calmer place to <span className="italic text-[var(--accent)]">prepare seriously</span>.
              </>
            )}
          </h1>
          <p className="max-w-2xl text-[15px] leading-relaxed text-[var(--ink-secondary)]">
            PrepAI organizes your exam syllabus, practice drills, revision schedules, and real-time
            multilingual voice tutoring around your actual progress—with zero fabricated metrics.
          </p>
        </div>

        <div className="shrink-0">
          <label
            htmlFor="dashboard-language"
            className="mb-1.5 flex items-center gap-1.5 text-[11.5px] font-semibold uppercase tracking-[0.05em] text-[var(--ink-muted)]"
          >
            <Globe className="h-3.5 w-3.5" />
            <span>Study Language</span>
          </label>
          <div className="inline-flex rounded-lg border border-[var(--border)] bg-[var(--surface)] p-1">
            {(meta?.supportedLanguages ?? [
              { code: "en", label: "English", nativeLabel: "English" },
              { code: "hi", label: "Hindi", nativeLabel: "हिन्दी" },
              { code: "hinglish", label: "Hinglish", nativeLabel: "Hinglish" },
            ]).map((lang) => {
              const active = preferredLanguage === lang.code;
              return (
                <button
                  key={lang.code}
                  type="button"
                  aria-pressed={active}
                  onClick={() => handleLanguageChange(lang.code)}
                  className={`rounded-md px-3 py-1.5 text-[13px] font-medium ${
                    active
                      ? "bg-[var(--accent)] text-white"
                      : "text-[var(--ink-secondary)] hover:text-[var(--ink)]"
                  }`}
                >
                  {lang.nativeLabel}
                </button>
              );
            })}
          </div>
        </div>
      </section>

      {apiError && (
        <div
          role="alert"
          className="flex items-center justify-between gap-4 rounded-xl border border-[#e7cba8] bg-[var(--warning-soft)] px-4 py-3 text-[13.5px] text-[var(--warning)]"
        >
          <span>{apiError}</span>
          <span className="shrink-0 text-xs font-semibold">Local Dev</span>
        </div>
      )}

      {!user && (
        <div className="surface-subtle flex flex-col gap-3 px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
          <p className="text-[13.5px] text-[var(--ink-secondary)]">
            Sign in to persist your target exam, study language, and daily goal across sessions.
          </p>
          <Link
            href="/auth"
            className="inline-flex shrink-0 items-center gap-1.5 rounded-lg bg-[var(--accent)] px-3.5 py-2 text-[13px] font-medium text-white hover:bg-[var(--accent-hover)]"
          >
            <LogIn className="h-3.5 w-3.5" />
            <span>Sign In / Register</span>
          </Link>
        </div>
      )}

      <section aria-label="Study Overview">
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {kpiSlots.map((slot) => {
            const Icon = slot.icon;
            return (
              <div key={slot.label} className="surface-card p-5">
                <div className="flex items-center justify-between">
                  <span className="text-[12.5px] font-medium text-[var(--ink-secondary)]">
                    {slot.label}
                  </span>
                  <Icon className="h-4 w-4 text-[var(--ink-muted)]" strokeWidth={1.75} />
                </div>
                <div className="mt-3 text-[24px] font-semibold tracking-tight text-[var(--ink)]">
                  {slot.value}
                </div>
                <p className="mt-1 text-[12px] text-[var(--ink-muted)]">{slot.detail}</p>
              </div>
            );
          })}
        </div>
      </section>

      <section className="grid gap-6 lg:grid-cols-3">
        <div className="surface-card p-6 lg:col-span-2">
          <div className="flex items-center justify-between border-b border-[var(--border)] pb-4">
            <div>
              <h2 className="text-[16px] font-semibold tracking-tight text-[var(--ink)]">
                Workspace Setup Roadmap
              </h2>
              <p className="mt-0.5 text-[13px] text-[var(--ink-muted)]">
                {dashboard?.phaseNote ??
                  "Real data populates your dashboard automatically as you study."}
              </p>
            </div>
            <BookOpen className="h-4.5 w-4.5 text-[var(--accent)]" strokeWidth={1.8} />
          </div>

          <ol className="divide-y divide-[var(--border)]">
            {onboardingSteps.map((item) => (
              <li
                key={item.step}
                className="flex flex-col gap-3 py-5 first:pt-5 last:pb-1 sm:flex-row sm:items-start sm:justify-between"
              >
                <div className="flex gap-4">
                  <span className="pt-0.5 font-mono text-[12px] font-semibold text-[var(--accent)]">
                    {item.step}
                  </span>
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="text-[14.5px] font-semibold text-[var(--ink)]">{item.title}</h3>
                      <span
                        className={`rounded px-1.5 py-0.5 text-[10.5px] font-medium ${
                          item.phase === "Ready"
                            ? "bg-[var(--success-soft)] text-[var(--success)]"
                            : "bg-[var(--surface-subtle)] text-[var(--ink-muted)]"
                        }`}
                      >
                        {item.phase}
                      </span>
                    </div>
                    <p className="mt-1 max-w-xl text-[13.5px] leading-relaxed text-[var(--ink-secondary)]">
                      {item.description}
                    </p>
                  </div>
                </div>
                <Link
                  href={item.href}
                  className="inline-flex shrink-0 items-center gap-1 self-start rounded-lg border border-[var(--border-strong)] bg-[var(--surface)] px-3 py-1.5 text-[12.5px] font-medium text-[var(--ink)] hover:border-[var(--accent)] hover:text-[var(--accent)]"
                >
                  <span>{item.cta}</span>
                  <ArrowRight className="h-3.5 w-3.5" />
                </Link>
              </li>
            ))}
          </ol>
        </div>

        <div className="surface-card flex flex-col justify-between p-6">
          <div>
            <div className="inline-flex h-10 w-10 items-center justify-center rounded-xl bg-[var(--accent-soft)] text-[var(--accent)]">
              <ShieldCheck className="h-5 w-5" strokeWidth={1.8} />
            </div>
            <h2 className="mt-4 text-[16px] font-semibold tracking-tight text-[var(--ink)]">
              Privacy-first voice sessions
            </h2>
            <p className="mt-1.5 text-[13.5px] leading-relaxed text-[var(--ink-secondary)]">
              Every voice conversation defaults to <strong>Do Not Save</strong>. Audio is never
              recorded or stored without your separate, explicit consent.
            </p>

            <ul className="mt-5 space-y-2.5 text-[13px] text-[var(--ink-secondary)]">
              <li className="flex items-start gap-2">
                <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-[var(--success)]" />
                <span>Three storage modes: None, Transcript, Audio + Transcript</span>
              </li>
              <li className="flex items-start gap-2">
                <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-[var(--success)]" />
                <span>Short-lived session tokens—no permanent API keys in browser</span>
              </li>
              <li className="flex items-start gap-2">
                <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-[var(--success)]" />
                <span>One-click deletion of transcripts &amp; private recordings</span>
              </li>
            </ul>
          </div>

          <Link
            href="/voice"
            className="mt-6 inline-flex w-full items-center justify-center gap-2 rounded-lg bg-[var(--accent)] px-4 py-2.5 text-[13.5px] font-medium text-white hover:bg-[var(--accent-hover)]"
          >
            <Mic className="h-4 w-4" />
            <span>Open Voice Studio Preview</span>
          </Link>
        </div>
      </section>

      <section className="surface-subtle flex flex-col gap-2 px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
        <p className="text-[13px] text-[var(--ink-secondary)]">
          <strong>Status:</strong> Phase 2 local authentication and profile persistence are active.
          Syllabus uploads, quizzes, and live voice tutoring follow in Phases 3–9.
        </p>
        {meta && (
          <span className="shrink-0 font-mono text-[12px] text-[var(--ink-muted)]">
            v{meta.version} · Phase {meta.phase}
          </span>
        )}
      </section>
    </div>
  );
}
