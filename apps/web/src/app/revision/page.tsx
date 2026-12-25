"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { Bookmark, Sparkles } from "lucide-react";
import { AiKeyBar } from "@/components/AiKeyBar";
import { useAuth } from "@/lib/auth-context";
import { studioRequest } from "@/lib/studio-api";

interface RevisionPack {
  id: string;
  examName: string;
  subjectName: string;
  onePageSummary: string;
  formulasAndRules: Array<{ name: string; formula: string; usage: string }>;
  comparisonTables: Array<{ title: string; headers: string[]; rows: string[][] }>;
  abbreviations: Array<{ abbr: string; fullForm: string; context: string }>;
  shortcutsAndTerms: Array<{ term: string; meaning: string; examTip: string }>;
  confusedConcepts: Array<{ pair: string; difference: string; memoryHook: string }>;
  mindMap?: { root: string; branches: Array<{ label: string; children: string[] }> };
  createdAt: string;
}

export default function RevisionCenterPage() {
  const { user, loading: authLoading } = useAuth();
  const [packs, setPacks] = useState<RevisionPack[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [examName, setExamName] = useState("Competitive Examination");
  const [subjectName, setSubjectName] = useState("");
  const [topicsCsv, setTopicsCsv] = useState("");
  const [language, setLanguage] = useState<"en" | "hi" | "hinglish">("en");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!user) return;
    try {
      const list = await studioRequest<RevisionPack[]>("/revision-packs");
      setPacks(list);
      if (list.length > 0 && !selectedId) setSelectedId(list[0].id);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load revision packs");
    }
  }, [user, selectedId]);

  useEffect(() => {
    void load();
  }, [load]);

  const handleGenerate = async () => {
    if (!subjectName.trim()) return;
    setBusy(true);
    setError(null);
    try {
      const topics = topicsCsv
        .split(",")
        .map((t) => t.trim())
        .filter(Boolean);
      const created = await studioRequest<RevisionPack>("/revision-packs/generate", {
        method: "POST",
        body: JSON.stringify({ examName, subjectName: subjectName.trim(), topics, language }),
      });
      setPacks((prev) => [created, ...prev]);
      setSelectedId(created.id);
      setSubjectName("");
      setTopicsCsv("");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to generate revision pack");
    } finally {
      setBusy(false);
    }
  };

  const selected = packs.find((p) => p.id === selectedId) ?? packs[0] ?? null;

  if (authLoading) return <div className="surface-card p-6 text-sm">Checking session…</div>;
  if (!user) {
    return (
      <div className="surface-card space-y-3 p-8">
        <h1 className="font-display text-3xl text-[var(--ink)]">Revision Center</h1>
        <p className="text-[14px] text-[var(--ink-secondary)]">
          Sign in to generate one-page subject revision packs with formulas, comparison tables,
          abbreviations, confused concepts, and mind maps.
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
          Revision Center (One-Page Packs)
        </h1>
        <p className="mt-1 text-[14.5px] text-[var(--ink-secondary)]">
          Last-minute revision sheets: summary, formulas, comparison tables, abbreviations,
          commonly confused pairs, and mind map tree.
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
          <input value={subjectName} onChange={(e) => setSubjectName(e.target.value)} placeholder="Subject (required)" className="rounded-lg border border-[var(--border-strong)] px-3 py-2 text-[13px]" />
          <input value={topicsCsv} onChange={(e) => setTopicsCsv(e.target.value)} placeholder="Key topics (comma-separated)" className="rounded-lg border border-[var(--border-strong)] px-3 py-2 text-[13px]" />
          <select value={language} onChange={(e) => setLanguage(e.target.value as typeof language)} className="rounded-lg border border-[var(--border-strong)] px-3 py-2 text-[13px]">
            <option value="en">English</option>
            <option value="hi">Hindi</option>
            <option value="hinglish">Hinglish</option>
          </select>
        </div>
        <button
          type="button"
          disabled={busy || !subjectName.trim()}
          onClick={() => void handleGenerate()}
          className="inline-flex items-center gap-2 rounded-lg bg-[var(--accent)] px-4 py-2 text-[13px] font-medium text-white hover:bg-[var(--accent-hover)] disabled:opacity-50"
        >
          <Sparkles className="h-3.5 w-3.5" />
          <span>{busy ? "Building Revision Pack…" : "Generate Revision Pack"}</span>
        </button>
      </section>

      <div className="grid gap-5 lg:grid-cols-[240px_1fr]">
        <aside className="surface-card space-y-2 p-4">
          <div className="text-xs font-semibold uppercase tracking-wider text-[var(--ink-muted)]">
            Saved Packs ({packs.length})
          </div>
          {packs.length === 0 ? (
            <p className="text-xs text-[var(--ink-muted)]">None generated yet.</p>
          ) : (
            packs.map((p) => (
              <button
                key={p.id}
                type="button"
                onClick={() => setSelectedId(p.id)}
                className={`w-full rounded-lg border px-3 py-2 text-left text-[12.5px] ${
                  selected?.id === p.id
                    ? "border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]"
                    : "border-[var(--border)] bg-[var(--canvas)]"
                }`}
              >
                <div className="truncate font-semibold">{p.subjectName}</div>
                <div className="truncate text-[11px] opacity-80">{p.examName}</div>
              </button>
            ))
          )}
        </aside>

        <section className="surface-card space-y-5 p-6">
          {!selected ? (
            <div className="flex items-center gap-2 text-sm text-[var(--ink-muted)]">
              <Bookmark className="h-4 w-4" />
              <span>Select or generate a subject revision pack.</span>
            </div>
          ) : (
            <>
              <div>
                <h2 className="font-display text-2xl text-[var(--ink)]">{selected.subjectName}</h2>
                <p className="text-xs text-[var(--ink-muted)]">{selected.examName}</p>
              </div>

              <div className="surface-subtle p-4">
                <h3 className="mb-1 text-xs font-semibold uppercase text-[var(--accent)]">One-Page Summary</h3>
                <div className="whitespace-pre-wrap text-[13.5px] leading-relaxed">{selected.onePageSummary}</div>
              </div>

              {selected.formulasAndRules?.length > 0 && (
                <div className="space-y-2">
                  <h3 className="text-sm font-semibold">Formulas &amp; Rules</h3>
                  <div className="grid gap-2 sm:grid-cols-2">
                    {selected.formulasAndRules.map((f, i) => (
                      <div key={i} className="surface-subtle p-3 text-xs">
                        <div className="font-semibold text-[var(--ink)]">{f.name}</div>
                        <div className="mt-1 font-mono text-[var(--accent)]">{f.formula}</div>
                        <div className="mt-1 text-[var(--ink-secondary)]">{f.usage}</div>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {selected.confusedConcepts?.length > 0 && (
                <div className="space-y-2">
                  <h3 className="text-sm font-semibold">Commonly Confused Concepts</h3>
                  <div className="space-y-2">
                    {selected.confusedConcepts.map((c, i) => (
                      <div key={i} className="surface-subtle p-3 text-xs">
                        <div className="font-semibold text-[var(--warning)]">{c.pair}</div>
                        <div className="mt-0.5 text-[var(--ink)]">{c.difference}</div>
                        <div className="mt-0.5 text-[var(--ink-muted)]">Memory Hook: {c.memoryHook}</div>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {selected.mindMap && selected.mindMap.branches?.length > 0 && (
                <div className="space-y-2">
                  <h3 className="text-sm font-semibold">Mind Map: {selected.mindMap.root}</h3>
                  <div className="grid gap-2 sm:grid-cols-2">
                    {selected.mindMap.branches.map((b, i) => (
                      <div key={i} className="rounded-lg border border-[var(--border)] bg-[var(--canvas)] p-3 text-xs">
                        <div className="font-semibold text-[var(--accent)]">{b.label}</div>
                        <ul className="mt-1 space-y-0.5 text-[var(--ink-secondary)]">
                          {(b.children || []).map((ch, j) => (
                            <li key={j}>• {ch}</li>
                          ))}
                        </ul>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </>
          )}
        </section>
      </div>
    </div>
  );
}
