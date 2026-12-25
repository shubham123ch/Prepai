"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { FileSearch, Sparkles } from "lucide-react";
import { AiKeyBar } from "@/components/AiKeyBar";
import { useAuth } from "@/lib/auth-context";
import { studioRequest } from "@/lib/studio-api";

interface PyqPaper {
  id: string;
  examName: string;
  year: string;
  sourceFileName: string;
  extractedCount: number;
  patternSummary: string;
  syllabusAlignment: string;
  recurringConcepts: Array<{
    concept: string;
    subject: string;
    frequency: number;
    insight: string;
  }>;
  createdAt: string;
}

export default function PyqAnalyzerPage() {
  const { user, loading: authLoading } = useAuth();
  const [papers, setPapers] = useState<PyqPaper[]>([]);
  const [examName, setExamName] = useState("SSC CGL / GATE / UPSC");
  const [year, setYear] = useState("2025");
  const [language, setLanguage] = useState<"en" | "hi" | "hinglish">("en");
  const [rawText, setRawText] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!user) return;
    try {
      setPapers(await studioRequest<PyqPaper[]>("/pyq"));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load PYQ papers");
    }
  }, [user]);

  useEffect(() => {
    void load();
  }, [load]);

  const handleAnalyze = async () => {
    if (!file && !rawText.trim()) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const fd = new FormData();
      fd.append("examName", examName);
      fd.append("year", year);
      fd.append("language", language);
      if (rawText.trim()) fd.append("rawText", rawText.trim());
      if (file) fd.append("file", file);
      const res = await studioRequest<PyqPaper>("/pyq/analyze", {
        method: "POST",
        body: fd,
      });
      setPapers((prev) => [res, ...prev]);
      setRawText("");
      setFile(null);
      setNotice(
        `Analyzed "${res.sourceFileName}" — extracted ${res.extractedCount} questions directly into your Question Bank.`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : "PYQ analysis failed");
    } finally {
      setBusy(false);
    }
  };

  if (authLoading) return <div className="surface-card p-6 text-sm">Checking session…</div>;
  if (!user) {
    return (
      <div className="surface-card space-y-3 p-8">
        <h1 className="font-display text-3xl text-[var(--ink)]">Previous-Year Papers (PYQ)</h1>
        <p className="text-[14px] text-[var(--ink-secondary)]">
          Sign in to analyze previous-year papers and auto-extract questions into your Question Bank.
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
          PYQ Analyzer &amp; Pattern Extractor
        </h1>
        <p className="mt-1 text-[14.5px] text-[var(--ink-secondary)]">
          Upload a PDF/DOCX/TXT previous-year question paper (or paste questions) to extract items
          into your Question Bank and uncover recurring concepts.
        </p>
      </div>

      <AiKeyBar />

      {error && (
        <div className="rounded-xl border border-[var(--warning)]/30 bg-[var(--warning-soft)] p-3.5 text-[13px] text-[var(--warning)]">
          {error}
        </div>
      )}
      {notice && (
        <div className="rounded-xl border border-[var(--success)]/30 bg-[var(--success-soft)] p-3.5 text-[13px] text-[var(--success)]">
          {notice}{" "}
          <Link href="/question-bank" className="font-semibold underline">
            Open Question Bank
          </Link>
        </div>
      )}

      <section className="surface-card space-y-4 p-5">
        <div className="grid gap-3 sm:grid-cols-4">
          <input value={examName} onChange={(e) => setExamName(e.target.value)} placeholder="Exam Name" className="rounded-lg border border-[var(--border-strong)] px-3 py-2 text-[13px] sm:col-span-2" />
          <input value={year} onChange={(e) => setYear(e.target.value)} placeholder="Year (e.g. 2025)" className="rounded-lg border border-[var(--border-strong)] px-3 py-2 text-[13px]" />
          <select value={language} onChange={(e) => setLanguage(e.target.value as typeof language)} className="rounded-lg border border-[var(--border-strong)] px-3 py-2 text-[13px]">
            <option value="en">English</option>
            <option value="hi">Hindi</option>
            <option value="hinglish">Hinglish</option>
          </select>
        </div>

        <input
          type="file"
          accept=".pdf,.docx,.pptx,.txt"
          onChange={(e) => setFile(e.target.files?.[0] ?? null)}
          className="block w-full text-xs text-[var(--ink-secondary)] file:mr-3 file:rounded-md file:border file:border-[var(--border-strong)] file:bg-[var(--surface-subtle)] file:px-3 file:py-1.5 file:text-xs file:font-medium"
        />

        <textarea
          rows={5}
          value={rawText}
          onChange={(e) => setRawText(e.target.value)}
          placeholder="Or paste previous-year question paper text here…"
          className="w-full rounded-lg border border-[var(--border-strong)] bg-[var(--surface)] px-3 py-2 text-[13px]"
        />

        <button
          type="button"
          disabled={busy || (!file && !rawText.trim())}
          onClick={() => void handleAnalyze()}
          className="inline-flex items-center gap-2 rounded-lg bg-[var(--accent)] px-4 py-2 text-[13px] font-medium text-white hover:bg-[var(--accent-hover)] disabled:opacity-50"
        >
          <Sparkles className="h-3.5 w-3.5" />
          <span>{busy ? "Analyzing PYQ…" : "Analyze Paper & Extract Questions"}</span>
        </button>
      </section>

      <div className="space-y-4">
        {papers.length === 0 ? (
          <div className="surface-card flex items-center gap-3 p-6 text-sm text-[var(--ink-muted)]">
            <FileSearch className="h-5 w-5" />
            <span>No previous-year papers analyzed yet.</span>
          </div>
        ) : (
          papers.map((paper) => (
            <article key={paper.id} className="surface-card space-y-3 p-5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="text-[16px] font-semibold text-[var(--ink)]">
                    {paper.examName} ({paper.year || "PYQ"})
                  </h2>
                  <p className="text-xs text-[var(--ink-muted)]">
                    {paper.sourceFileName} · {paper.extractedCount} questions extracted to Question Bank
                  </p>
                </div>
              </div>
              <p className="text-[13.5px] leading-relaxed text-[var(--ink)]">{paper.patternSummary}</p>
              {paper.syllabusAlignment && (
                <p className="text-xs text-[var(--ink-secondary)]">
                  <strong>Syllabus Alignment:</strong> {paper.syllabusAlignment}
                </p>
              )}
              {paper.recurringConcepts?.length > 0 && (
                <div className="grid gap-2 sm:grid-cols-2">
                  {paper.recurringConcepts.map((rc, i) => (
                    <div key={i} className="surface-subtle p-3 text-xs">
                      <div className="font-semibold text-[var(--ink)]">
                        {rc.concept} <span className="text-[var(--accent)]">(×{rc.frequency})</span>
                      </div>
                      <div className="text-[var(--ink-secondary)]">{rc.insight}</div>
                    </div>
                  ))}
                </div>
              )}
            </article>
          ))
        )}
      </div>
    </div>
  );
}
