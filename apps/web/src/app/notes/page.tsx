"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { Download, Languages, Sparkles, Trash2 } from "lucide-react";
import { AiKeyBar } from "@/components/AiKeyBar";
import { useAuth } from "@/lib/auth-context";
import { NOTE_SECTIONS, studioRequest } from "@/lib/studio-api";

interface ConceptNoteRecord {
  id: string;
  examName: string;
  subjectName: string;
  topicTitle: string;
  mode: string;
  language: string;
  completenessScore: number;
  sections: Record<string, string>;
  coverageChecklist?: Array<{ item: string; covered: boolean; evidence: string }>;
  model?: string;
  createdAt: string;
}

export default function ConceptNotesPage() {
  const { user, loading: authLoading } = useAuth();
  const [notes, setNotes] = useState<ConceptNoteRecord[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [examName, setExamName] = useState("SSC CGL / Competitive Exam");
  const [subjectName, setSubjectName] = useState("General Studies");
  const [topicTitle, setTopicTitle] = useState("");
  const [language, setLanguage] = useState<"en" | "hi" | "hinglish">("en");
  const [mode, setMode] = useState<"beginner" | "exam" | "advanced">("exam");
  const [busy, setBusy] = useState(false);
  const [translated, setTranslated] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!user) return;
    try {
      const list = await studioRequest<ConceptNoteRecord[]>("/notes");
      setNotes(list);
      if (list.length > 0 && !selectedId) setSelectedId(list[0].id);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load notes");
    }
  }, [user, selectedId]);

  useEffect(() => {
    void load();
  }, [load]);

  const handleGenerate = async () => {
    if (!topicTitle.trim()) return;
    setBusy(true);
    setError(null);
    setTranslated(null);
    try {
      const created = await studioRequest<ConceptNoteRecord>("/notes/generate", {
        method: "POST",
        body: JSON.stringify({
          examName: examName.trim(),
          subjectName: subjectName.trim(),
          topicTitle: topicTitle.trim(),
          language,
          mode,
        }),
      });
      setNotes((prev) => [created, ...prev]);
      setSelectedId(created.id);
      setTopicTitle("");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to generate concept notes");
    } finally {
      setBusy(false);
    }
  };

  const selected = notes.find((n) => n.id === selectedId) ?? notes[0] ?? null;

  const exportMarkdown = (note: ConceptNoteRecord) => {
    const md = [
      `# ${note.topicTitle}`,
      `**Exam:** ${note.examName} | **Subject:** ${note.subjectName} | **Mode:** ${note.mode} | **Completeness:** ${note.completenessScore}%`,
      "",
      ...NOTE_SECTIONS.map((s) => `## ${s.label}\n\n${note.sections[s.key] || "—"}\n`),
    ].join("\n");
    const blob = new Blob([md], { type: "text/markdown;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${note.topicTitle.toLowerCase().replace(/[^a-z0-9]+/g, "-")}.md`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleTranslate = async (target: "hi" | "en" | "hinglish") => {
    if (!selected) return;
    setBusy(true);
    setError(null);
    try {
      const combined = NOTE_SECTIONS.slice(0, 6)
        .map((s) => `## ${s.label}\n${selected.sections[s.key] || ""}`)
        .join("\n\n");
      const res = await studioRequest<{ translatedText: string }>("/translate", {
        method: "POST",
        body: JSON.stringify({ content: combined, targetLanguage: target }),
      });
      setTranslated(res.translatedText);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Translation failed");
    } finally {
      setBusy(false);
    }
  };

  const handleDelete = async (id: string) => {
    try {
      await studioRequest(`/notes/${id}`, { method: "DELETE" });
      setNotes((prev) => prev.filter((n) => n.id !== id));
      if (selectedId === id) setSelectedId(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Delete failed");
    }
  };

  if (authLoading) return <div className="surface-card p-6 text-sm">Checking session…</div>;
  if (!user) {
    return (
      <div className="surface-card space-y-3 p-8">
        <h1 className="font-display text-3xl text-[var(--ink)]">Concept Notes (16-Section)</h1>
        <p className="text-[14px] text-[var(--ink-secondary)]">
          Sign in to generate and save deep exam-ready 16-section concept notes.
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
          Concept Notes Studio (16 Sections)
        </h1>
        <p className="mt-1 text-[14.5px] text-[var(--ink-secondary)]">
          Deep structured notes covering definitions, principles, comparisons, flowcharts, exam
          facts, commonly confused concepts, and quick revision summaries.
        </p>
      </div>

      <AiKeyBar />

      {error && (
        <div className="rounded-xl border border-[var(--warning)]/30 bg-[var(--warning-soft)] p-3.5 text-[13px] text-[var(--warning)]">
          {error}
        </div>
      )}

      <section className="surface-card space-y-4 p-5">
        <h2 className="text-[15px] font-semibold">Generate New 16-Section Note</h2>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
          <input
            value={examName}
            onChange={(e) => setExamName(e.target.value)}
            placeholder="Exam (e.g. UPSC CSE, GATE CS)"
            className="rounded-lg border border-[var(--border-strong)] bg-[var(--surface)] px-3 py-2 text-[13px]"
          />
          <input
            value={subjectName}
            onChange={(e) => setSubjectName(e.target.value)}
            placeholder="Subject"
            className="rounded-lg border border-[var(--border-strong)] bg-[var(--surface)] px-3 py-2 text-[13px]"
          />
          <input
            value={topicTitle}
            onChange={(e) => setTopicTitle(e.target.value)}
            placeholder="Topic title (required)"
            className="rounded-lg border border-[var(--border-strong)] bg-[var(--surface)] px-3 py-2 text-[13px] lg:col-span-1"
          />
          <select
            value={mode}
            onChange={(e) => setMode(e.target.value as "beginner" | "exam" | "advanced")}
            className="rounded-lg border border-[var(--border-strong)] bg-[var(--surface)] px-3 py-2 text-[13px]"
          >
            <option value="beginner">Beginner Mode</option>
            <option value="exam">Exam-Focused</option>
            <option value="advanced">Advanced Mode</option>
          </select>
          <select
            value={language}
            onChange={(e) => setLanguage(e.target.value as "en" | "hi" | "hinglish")}
            className="rounded-lg border border-[var(--border-strong)] bg-[var(--surface)] px-3 py-2 text-[13px]"
          >
            <option value="en">English</option>
            <option value="hi">Hindi (हिन्दी)</option>
            <option value="hinglish">Hinglish</option>
          </select>
        </div>
        <button
          type="button"
          disabled={busy || !topicTitle.trim()}
          onClick={() => void handleGenerate()}
          className="inline-flex items-center gap-2 rounded-lg bg-[var(--accent)] px-4 py-2 text-[13px] font-medium text-white hover:bg-[var(--accent-hover)] disabled:opacity-50"
        >
          <Sparkles className="h-3.5 w-3.5" />
          <span>{busy ? "Generating 16 sections…" : "Generate Concept Notes"}</span>
        </button>
      </section>

      <div className="grid gap-5 lg:grid-cols-[260px_1fr]">
        <aside className="surface-card space-y-2 p-4">
          <div className="text-xs font-semibold uppercase tracking-wider text-[var(--ink-muted)]">
            Saved Notes ({notes.length})
          </div>
          {notes.length === 0 ? (
            <p className="text-xs text-[var(--ink-muted)]">No notes saved yet.</p>
          ) : (
            notes.map((n) => (
              <button
                key={n.id}
                type="button"
                onClick={() => {
                  setSelectedId(n.id);
                  setTranslated(null);
                }}
                className={`w-full rounded-lg border px-3 py-2 text-left text-[12.5px] ${
                  selected?.id === n.id
                    ? "border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]"
                    : "border-[var(--border)] bg-[var(--canvas)] text-[var(--ink)] hover:border-[var(--border-strong)]"
                }`}
              >
                <div className="truncate font-semibold">{n.topicTitle}</div>
                <div className="truncate text-[11px] opacity-80">
                  {n.subjectName} · {n.completenessScore}%
                </div>
              </button>
            ))
          )}
        </aside>

        <section className="surface-card space-y-5 p-6">
          {!selected ? (
            <p className="text-sm text-[var(--ink-muted)]">
              Generate or select a concept note to read all 16 structured sections.
            </p>
          ) : (
            <>
              <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[var(--border)] pb-4">
                <div>
                  <h2 className="font-display text-2xl text-[var(--ink)]">{selected.topicTitle}</h2>
                  <p className="text-xs text-[var(--ink-muted)]">
                    {selected.examName} · {selected.subjectName} · {selected.mode} mode ·{" "}
                    {selected.completenessScore}% complete
                    {selected.model ? ` · ${selected.model}` : ""}
                  </p>
                </div>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void handleTranslate("hi")}
                    className="inline-flex items-center gap-1 rounded-md border border-[var(--border-strong)] px-2.5 py-1.5 text-xs font-medium hover:border-[var(--accent)]"
                  >
                    <Languages className="h-3.5 w-3.5" /> Hindi
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void handleTranslate("hinglish")}
                    className="inline-flex items-center gap-1 rounded-md border border-[var(--border-strong)] px-2.5 py-1.5 text-xs font-medium hover:border-[var(--accent)]"
                  >
                    <Languages className="h-3.5 w-3.5" /> Hinglish
                  </button>
                  <button
                    type="button"
                    onClick={() => exportMarkdown(selected)}
                    className="inline-flex items-center gap-1 rounded-md border border-[var(--border-strong)] px-2.5 py-1.5 text-xs font-medium hover:border-[var(--accent)]"
                  >
                    <Download className="h-3.5 w-3.5" /> Export .md
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleDelete(selected.id)}
                    className="rounded-md p-1.5 text-[var(--ink-muted)] hover:text-[var(--warning)]"
                    aria-label="Delete note"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              </div>

              {translated && (
                <div className="rounded-xl border border-[var(--accent)]/30 bg-[var(--accent-soft)]/50 p-4">
                  <div className="mb-1 text-xs font-semibold text-[var(--accent)]">
                    Translated Preview (first 6 sections)
                  </div>
                  <pre className="whitespace-pre-wrap font-sans text-[13px] leading-relaxed text-[var(--ink)]">
                    {translated}
                  </pre>
                </div>
              )}

              <div className="space-y-4">
                {NOTE_SECTIONS.map((s) => (
                  <div key={s.key} className="surface-subtle space-y-1.5 p-4">
                    <h3 className="text-[13.5px] font-semibold text-[var(--accent)]">{s.label}</h3>
                    <div className="whitespace-pre-wrap text-[13.5px] leading-relaxed text-[var(--ink)]">
                      {selected.sections?.[s.key] || "—"}
                    </div>
                  </div>
                ))}
              </div>
            </>
          )}
        </section>
      </div>
    </div>
  );
}
