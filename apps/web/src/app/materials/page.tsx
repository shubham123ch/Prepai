"use client";

import Link from "next/link";
import { useEffect, useState, type FormEvent } from "react";
import {
  AlertTriangle,
  Database,
  FileText,
  LogIn,
  Search,
  Sparkles,
  Trash2,
} from "lucide-react";
import type {
  AppMetaResponse,
  DifficultyLevel,
  GeneratedContentItem,
  LanguageMode,
  SemanticSearchResponse,
  StructuredSubject,
  StudyMaterialKind,
  SyllabusSummary,
} from "@prepai/shared-types";
import { prepAiClient } from "@/lib/api";
import { useAuth } from "@/lib/auth-context";

const NOTE_KINDS: Array<{ value: StudyMaterialKind; label: string }> = [
  { value: "short_notes", label: "Short Notes" },
  { value: "detailed_explanation", label: "Detailed Explanation" },
  { value: "revision_notes", label: "Revision Notes" },
  { value: "formula_sheet", label: "Formula Sheet" },
  { value: "comparison_table", label: "Comparison Table" },
  { value: "summary", label: "Summary" },
];

export default function StudyMaterialsPage() {
  const { user, loading: authLoading } = useAuth();
  const [meta, setMeta] = useState<AppMetaResponse | null>(null);
  const [syllabuses, setSyllabuses] = useState<SyllabusSummary[]>([]);
  const [syllabusId, setSyllabusId] = useState("");
  const [subjects, setSubjects] = useState<StructuredSubject[]>([]);
  const [topicId, setTopicId] = useState("");
  const [kind, setKind] = useState<StudyMaterialKind>("short_notes");
  const [language, setLanguage] = useState<LanguageMode>("hinglish");
  const [difficulty, setDifficulty] = useState<DifficultyLevel>("intermediate");
  const [items, setItems] = useState<GeneratedContentItem[]>([]);
  const [activeItem, setActiveItem] = useState<GeneratedContentItem | null>(null);

  const [searchQuery, setSearchQuery] = useState("");
  const [searchResults, setSearchResults] = useState<SemanticSearchResponse["results"] | null>(
    null
  );

  const [indexing, setIndexing] = useState(false);
  const [generating, setGenerating] = useState(false);
  const [searching, setSearching] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    prepAiClient
      .getMeta()
      .then(setMeta)
      .catch(() => {});
  }, []);

  useEffect(() => {
    if (!user) return;
    prepAiClient
      .listSyllabuses()
      .then((list) => {
        setSyllabuses(list);
        if (list[0]) setSyllabusId((prev) => prev || list[0].id);
      })
      .catch(() => {});
    prepAiClient
      .listContent()
      .then((list) => {
        const notesOnly = list.filter((i) => i.kind !== "flashcards");
        setItems(notesOnly);
        if (notesOnly[0]) setActiveItem(notesOnly[0]);
      })
      .catch(() => {});
  }, [user]);

  useEffect(() => {
    if (!user || !syllabusId) {
      setSubjects([]);
      setTopicId("");
      return;
    }
    prepAiClient
      .getSyllabusTopics(syllabusId)
      .then((res) => {
        setSubjects(res.subjects);
        const firstTopic = res.subjects[0]?.chapters[0]?.topics[0]?.id ?? "";
        setTopicId(firstTopic);
      })
      .catch(() => {});
  }, [user, syllabusId]);

  const flatTopics = subjects.flatMap((subj) =>
    subj.chapters.flatMap((chap) =>
      chap.topics.map((t) => ({
        id: t.id,
        label: `${subj.name} · ${t.title}`,
      }))
    )
  );

  const handleIndex = async () => {
    if (!syllabusId) return;
    setIndexing(true);
    setError(null);
    setNotice(null);
    try {
      const res = await prepAiClient.indexSyllabus(syllabusId);
      setNotice(
        `Indexed ${res.indexedChunks} new chunk(s) (${res.skippedChunks} cached, ${res.totalChunks} total).`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : "Indexing failed.");
    } finally {
      setIndexing(false);
    }
  };

  const handleGenerate = async (e: FormEvent) => {
    e.preventDefault();
    if (!syllabusId || !topicId) return;
    setGenerating(true);
    setError(null);
    setNotice(null);
    try {
      const created = await prepAiClient.generateContent({
        syllabusId,
        topicId,
        kind,
        language,
        difficulty,
      });
      setActiveItem(created);
      setItems((prev) => [created, ...prev.filter((i) => i.id !== created.id)]);
      setNotice(
        created.cached
          ? "Loaded saved version from cache (0 tokens spent)."
          : `Generated v${created.version} (${created.inputTokens + created.outputTokens} tokens).`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : "Generation failed.");
    } finally {
      setGenerating(false);
    }
  };

  const handleSearch = async (e: FormEvent) => {
    e.preventDefault();
    if (searchQuery.trim().length < 2) return;
    setSearching(true);
    setError(null);
    try {
      const res = await prepAiClient.searchContent(searchQuery.trim(), syllabusId || undefined);
      setSearchResults(res.results);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Semantic search failed.");
    } finally {
      setSearching(false);
    }
  };

  const handleDelete = async (contentId: string) => {
    try {
      await prepAiClient.deleteContent(contentId);
      setItems((prev) => prev.filter((i) => i.id !== contentId));
      if (activeItem?.id === contentId) setActiveItem(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Delete failed.");
    }
  };

  if (authLoading) {
    return <p className="text-[14px] text-[var(--ink-muted)]">Checking session...</p>;
  }

  if (!user) {
    return (
      <div className="surface-card max-w-xl space-y-4 p-8">
        <h1 className="font-display text-3xl text-[var(--ink)]">Sign in for Study Materials</h1>
        <p className="text-[14.5px] leading-relaxed text-[var(--ink-secondary)]">
          Generate syllabus-grounded notes, revision sheets, summaries, and semantic search over
          your uploaded syllabuses in English, हिन्दी, or Hinglish.
        </p>
        <Link
          href="/auth"
          className="inline-flex items-center gap-2 rounded-lg bg-[var(--accent)] px-4 py-2.5 text-[13.5px] font-medium text-white hover:bg-[var(--accent-hover)]"
        >
          <LogIn className="h-4 w-4" />
          <span>Go to Sign In</span>
        </Link>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="font-display text-3xl text-[var(--ink)] sm:text-4xl">Study Materials</h1>
          <p className="mt-1 max-w-2xl text-[14.5px] text-[var(--ink-secondary)]">
            Generate reusable, syllabus-grounded study guides with source page citations and token
            caching across English, हिन्दी, and Hinglish.
          </p>
        </div>
        {meta && !meta.aiConfigured && (
          <span className="inline-flex w-fit items-center gap-1.5 rounded-md border border-[#e7cba8] bg-[var(--warning-soft)] px-3 py-1.5 text-[12px] font-semibold text-[var(--warning)]">
            <AlertTriangle className="h-3.5 w-3.5" />
            <span>AI key not configured on backend</span>
          </span>
        )}
      </div>

      {error && (
        <div
          role="alert"
          className="flex items-start gap-2 rounded-xl border border-[#e7cba8] bg-[var(--warning-soft)] px-4 py-3 text-[13.5px] text-[var(--warning)]"
        >
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {notice && (
        <div className="rounded-xl border border-[#b9dfc9] bg-[var(--success-soft)] px-4 py-3 text-[13.5px] text-[var(--success)]">
          {notice}
        </div>
      )}

      {/* Generator Panel */}
      <form onSubmit={handleGenerate} className="surface-card grid gap-4 p-6 md:grid-cols-12">
        <div className="md:col-span-3">
          <label
            htmlFor="mat-syllabus"
            className="mb-1 block text-[12px] font-medium text-[var(--ink)]"
          >
            Syllabus
          </label>
          <select
            id="mat-syllabus"
            value={syllabusId}
            onChange={(e) => setSyllabusId(e.target.value)}
            className="w-full rounded-lg border border-[var(--border-strong)] bg-[var(--surface)] px-3 py-2 text-[13px]"
          >
            <option value="">Select syllabus</option>
            {syllabuses.map((s) => (
              <option key={s.id} value={s.id}>
                {s.title} (v{s.version})
              </option>
            ))}
          </select>
        </div>

        <div className="md:col-span-3">
          <label
            htmlFor="mat-topic"
            className="mb-1 block text-[12px] font-medium text-[var(--ink)]"
          >
            Topic
          </label>
          <select
            id="mat-topic"
            value={topicId}
            onChange={(e) => setTopicId(e.target.value)}
            className="w-full rounded-lg border border-[var(--border-strong)] bg-[var(--surface)] px-3 py-2 text-[13px]"
          >
            <option value="">Select topic</option>
            {flatTopics.map((t) => (
              <option key={t.id} value={t.id}>
                {t.label}
              </option>
            ))}
          </select>
        </div>

        <div className="md:col-span-2">
          <label htmlFor="mat-kind" className="mb-1 block text-[12px] font-medium text-[var(--ink)]">
            Format
          </label>
          <select
            id="mat-kind"
            value={kind}
            onChange={(e) => setKind(e.target.value as StudyMaterialKind)}
            className="w-full rounded-lg border border-[var(--border-strong)] bg-[var(--surface)] px-3 py-2 text-[13px]"
          >
            {NOTE_KINDS.map((k) => (
              <option key={k.value} value={k.value}>
                {k.label}
              </option>
            ))}
          </select>
        </div>

        <div className="md:col-span-2">
          <label htmlFor="mat-lang" className="mb-1 block text-[12px] font-medium text-[var(--ink)]">
            Language
          </label>
          <select
            id="mat-lang"
            value={language}
            onChange={(e) => setLanguage(e.target.value as LanguageMode)}
            className="w-full rounded-lg border border-[var(--border-strong)] bg-[var(--surface)] px-3 py-2 text-[13px]"
          >
            <option value="en">English</option>
            <option value="hi">हिन्दी</option>
            <option value="hinglish">Hinglish</option>
          </select>
        </div>

        <div className="md:col-span-2">
          <label htmlFor="mat-diff" className="mb-1 block text-[12px] font-medium text-[var(--ink)]">
            Level
          </label>
          <select
            id="mat-diff"
            value={difficulty}
            onChange={(e) => setDifficulty(e.target.value as DifficultyLevel)}
            className="w-full rounded-lg border border-[var(--border-strong)] bg-[var(--surface)] px-3 py-2 text-[13px]"
          >
            <option value="beginner">Beginner</option>
            <option value="intermediate">Intermediate</option>
            <option value="advanced">Advanced</option>
          </select>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 md:col-span-12">
          <button
            type="submit"
            disabled={generating || !syllabusId || !topicId}
            className="inline-flex items-center gap-1.5 rounded-lg bg-[var(--accent)] px-4 py-2 text-[13px] font-medium text-white hover:bg-[var(--accent-hover)] disabled:opacity-60"
          >
            <Sparkles className="h-4 w-4" />
            <span>{generating ? "Generating..." : "Generate Material"}</span>
          </button>
          <button
            type="button"
            disabled={indexing || !syllabusId}
            onClick={handleIndex}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--border-strong)] bg-[var(--surface)] px-3.5 py-2 text-[13px] font-medium text-[var(--ink)] hover:bg-[var(--surface-subtle)] disabled:opacity-60"
          >
            <Database className="h-4 w-4" />
            <span>{indexing ? "Indexing..." : "Index for Semantic Search"}</span>
          </button>
        </div>
      </form>

      {/* Semantic Search */}
      <form onSubmit={handleSearch} className="surface-card flex flex-col gap-3 p-4 sm:flex-row">
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-[var(--ink-muted)]" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Semantic search across indexed syllabus chunks..."
            className="w-full rounded-lg border border-[var(--border-strong)] bg-[var(--surface)] py-2 pl-9 pr-3 text-[13.5px]"
          />
        </div>
        <button
          type="submit"
          disabled={searching}
          className="rounded-lg border border-[var(--border-strong)] bg-[var(--canvas)] px-4 py-2 text-[13px] font-medium text-[var(--ink)] hover:border-[var(--accent)]"
        >
          {searching ? "Searching..." : "Search"}
        </button>
      </form>

      {searchResults && (
        <section className="surface-card space-y-2 p-5">
          <h2 className="text-[14px] font-semibold text-[var(--ink)]">
            Search Matches ({searchResults.length})
          </h2>
          {searchResults.length === 0 ? (
            <p className="text-[13px] text-[var(--ink-muted)]">
              No matching chunks found. Index your syllabus first.
            </p>
          ) : (
            searchResults.map((hit) => (
              <div
                key={hit.chunkId}
                className="rounded-lg border border-[var(--border)] bg-[var(--canvas)] p-3 text-[13px]"
              >
                <div className="flex items-center justify-between text-[11.5px] text-[var(--ink-muted)]">
                  <span>{String(hit.metadata.topicTitle ?? "")}</span>
                  <span className="font-mono">score {hit.score}</span>
                </div>
                <p className="mt-1 whitespace-pre-wrap text-[var(--ink-secondary)]">{hit.text}</p>
              </div>
            ))
          )}
        </section>
      )}

      {/* Library + Reader */}
      <div className="grid gap-6 lg:grid-cols-3">
        <aside className="surface-card space-y-2 p-4">
          <h2 className="px-2 pb-1 text-[12.5px] font-semibold uppercase tracking-[0.05em] text-[var(--ink-muted)]">
            Saved Materials ({items.length})
          </h2>
          {items.length === 0 ? (
            <p className="px-2 py-4 text-[13px] text-[var(--ink-muted)]">
              No study materials generated yet.
            </p>
          ) : (
            items.map((item) => (
              <div
                key={item.id}
                className={`rounded-lg border p-3 ${
                  activeItem?.id === item.id
                    ? "border-[var(--accent)] bg-[var(--accent-soft)]/50"
                    : "border-[var(--border)]"
                }`}
              >
                <button
                  type="button"
                  onClick={() => setActiveItem(item)}
                  className="w-full text-left"
                >
                  <div className="truncate text-[13.5px] font-semibold text-[var(--ink)]">
                    {item.topicTitle}
                  </div>
                  <div className="mt-1 flex items-center justify-between text-[11px] text-[var(--ink-muted)]">
                    <span className="capitalize">{item.kind.replace(/_/g, " ")}</span>
                    <span>
                      {item.language.toUpperCase()} · v{item.version}
                    </span>
                  </div>
                </button>
                <div className="mt-2 flex justify-end border-t border-[var(--border)] pt-1.5">
                  <button
                    type="button"
                    onClick={() => handleDelete(item.id)}
                    className="inline-flex items-center gap-1 text-[11px] text-[var(--ink-muted)] hover:text-[#a1300a]"
                  >
                    <Trash2 className="h-3 w-3" /> Delete
                  </button>
                </div>
              </div>
            ))
          )}
        </aside>

        <section className="surface-card p-6 lg:col-span-2">
          {!activeItem ? (
            <div className="py-12 text-center">
              <FileText className="mx-auto h-7 w-7 text-[var(--ink-muted)]" />
              <h2 className="mt-3 text-[15px] font-semibold text-[var(--ink)]">
                Select or generate study material
              </h2>
              <p className="mt-1 text-[13px] text-[var(--ink-secondary)]">
                Generated notes stay cached per syllabus version to avoid repeat token costs.
              </p>
            </div>
          ) : (
            <article className="space-y-4">
              <div className="flex flex-wrap items-start justify-between gap-2 border-b border-[var(--border)] pb-3">
                <div>
                  <h2 className="text-[18px] font-semibold text-[var(--ink)]">
                    {activeItem.topicTitle}
                  </h2>
                  <p className="text-[12px] text-[var(--ink-muted)]">
                    {activeItem.subjectName} · {activeItem.kind.replace(/_/g, " ")} ·{" "}
                    {activeItem.language.toUpperCase()} · {activeItem.difficulty}
                  </p>
                </div>
                <span className="rounded bg-[var(--surface-subtle)] px-2 py-1 font-mono text-[11px] text-[var(--ink-secondary)]">
                  {activeItem.model} · v{activeItem.version}
                </span>
              </div>
              <div className="whitespace-pre-wrap text-[14px] leading-relaxed text-[var(--ink)]">
                {activeItem.content}
              </div>
            </article>
          )}
        </section>
      </div>
    </div>
  );
}
