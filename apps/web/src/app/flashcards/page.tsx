"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import {
  AlertTriangle,
  ChevronLeft,
  ChevronRight,
  Layers,
  LogIn,
  RotateCcw,
  Sparkles,
} from "lucide-react";
import type {
  GeneratedContentItem,
  LanguageMode,
  StructuredSubject,
  SyllabusSummary,
} from "@prepai/shared-types";
import { prepAiClient } from "@/lib/api";
import { useAuth } from "@/lib/auth-context";

export default function FlashcardsPage() {
  const { user, loading: authLoading } = useAuth();
  const [syllabuses, setSyllabuses] = useState<SyllabusSummary[]>([]);
  const [syllabusId, setSyllabusId] = useState("");
  const [subjects, setSubjects] = useState<StructuredSubject[]>([]);
  const [topicId, setTopicId] = useState("");
  const [language, setLanguage] = useState<LanguageMode>("hinglish");

  const [decks, setDecks] = useState<GeneratedContentItem[]>([]);
  const [activeDeck, setActiveDeck] = useState<GeneratedContentItem | null>(null);
  const [cardIndex, setCardIndex] = useState(0);
  const [flipped, setFlipped] = useState(false);

  const [generating, setGenerating] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!user) return;
    prepAiClient
      .listSyllabuses()
      .then((list) => {
        setSyllabuses(list);
        if (list[0]) setSyllabusId(list[0].id);
      })
      .catch(() => {});
    prepAiClient
      .listContent({ kind: "flashcards" })
      .then((list) => {
        setDecks(list);
        if (list[0]) setActiveDeck(list[0]);
      })
      .catch(() => {});
  }, [user]);

  useEffect(() => {
    if (!user || !syllabusId) return;
    prepAiClient
      .getSyllabusTopics(syllabusId)
      .then((res) => {
        setSubjects(res.subjects);
        setTopicId(res.subjects[0]?.chapters[0]?.topics[0]?.id ?? "");
      })
      .catch(() => {});
  }, [user, syllabusId]);

  const flatTopics = subjects.flatMap((s) =>
    s.chapters.flatMap((c) => c.topics.map((t) => ({ id: t.id, label: `${s.name} · ${t.title}` })))
  );

  const handleGenerate = async () => {
    if (!syllabusId || !topicId) return;
    setGenerating(true);
    setError(null);
    try {
      const created = await prepAiClient.generateContent({
        syllabusId,
        topicId,
        kind: "flashcards",
        language,
        difficulty: "intermediate",
      });
      setDecks((prev) => [created, ...prev.filter((d) => d.id !== created.id)]);
      setActiveDeck(created);
      setCardIndex(0);
      setFlipped(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not generate flashcards.");
    } finally {
      setGenerating(false);
    }
  };

  if (authLoading) {
    return <p className="text-[14px] text-[var(--ink-muted)]">Checking session...</p>;
  }

  if (!user) {
    return (
      <div className="surface-card max-w-xl space-y-4 p-8">
        <h1 className="font-display text-3xl text-[var(--ink)]">Sign in for Flashcards</h1>
        <p className="text-[14.5px] leading-relaxed text-[var(--ink-secondary)]">
          Generate flip-card revision decks grounded in your uploaded syllabus topics.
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

  const cards = activeDeck?.flashcards ?? [];
  const currentCard = cards[cardIndex];

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-display text-3xl text-[var(--ink)] sm:text-4xl">Flashcards</h1>
        <p className="mt-1 text-[14.5px] text-[var(--ink-secondary)]">
          Active recall decks generated directly from your uploaded syllabus topics.
        </p>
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

      <div className="surface-card grid gap-3 p-5 md:grid-cols-12">
        <select
          value={syllabusId}
          onChange={(e) => setSyllabusId(e.target.value)}
          className="rounded-lg border border-[var(--border-strong)] bg-[var(--surface)] px-3 py-2 text-[13px] md:col-span-4"
        >
          <option value="">Select syllabus</option>
          {syllabuses.map((s) => (
            <option key={s.id} value={s.id}>
              {s.title}
            </option>
          ))}
        </select>
        <select
          value={topicId}
          onChange={(e) => setTopicId(e.target.value)}
          className="rounded-lg border border-[var(--border-strong)] bg-[var(--surface)] px-3 py-2 text-[13px] md:col-span-4"
        >
          <option value="">Select topic</option>
          {flatTopics.map((t) => (
            <option key={t.id} value={t.id}>
              {t.label}
            </option>
          ))}
        </select>
        <select
          value={language}
          onChange={(e) => setLanguage(e.target.value as LanguageMode)}
          className="rounded-lg border border-[var(--border-strong)] bg-[var(--surface)] px-3 py-2 text-[13px] md:col-span-2"
        >
          <option value="en">English</option>
          <option value="hi">हिन्दी</option>
          <option value="hinglish">Hinglish</option>
        </select>
        <button
          type="button"
          disabled={generating || !syllabusId || !topicId}
          onClick={handleGenerate}
          className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-[var(--accent)] px-4 py-2 text-[13px] font-medium text-white hover:bg-[var(--accent-hover)] disabled:opacity-60 md:col-span-2"
        >
          <Sparkles className="h-4 w-4" />
          <span>{generating ? "Creating..." : "Create Deck"}</span>
        </button>
      </div>

      {!currentCard ? (
        <div className="surface-card py-14 text-center">
          <Layers className="mx-auto h-7 w-7 text-[var(--ink-muted)]" />
          <h2 className="mt-3 text-[15px] font-semibold text-[var(--ink)]">
            No flashcard decks yet
          </h2>
          <p className="mt-1 text-[13px] text-[var(--ink-secondary)]">
            Select a topic above and generate a deck once the Gemini API key is configured.
          </p>
        </div>
      ) : (
        <div className="mx-auto max-w-2xl space-y-4">
          <div className="flex items-center justify-between text-[12.5px] text-[var(--ink-muted)]">
            <span>{activeDeck?.topicTitle}</span>
            <span>
              Card {cardIndex + 1} of {cards.length} ({decks.length} deck(s))
            </span>
          </div>

          <button
            type="button"
            onClick={() => setFlipped((f) => !f)}
            className="surface-card flex min-h-60 w-full flex-col items-center justify-center p-8 text-center hover:border-[var(--accent)]"
          >
            <span className="mb-3 rounded bg-[var(--surface-subtle)] px-2.5 py-0.5 text-[11px] font-semibold uppercase tracking-[0.06em] text-[var(--ink-muted)]">
              {flipped ? "Answer" : "Question"}
            </span>
            <p className="text-[19px] font-medium leading-relaxed text-[var(--ink)]">
              {flipped ? currentCard.back : currentCard.front}
            </p>
            {!flipped && currentCard.hint && (
              <p className="mt-4 text-[12.5px] text-[var(--ink-muted)]">
                Cue: {currentCard.hint}
              </p>
            )}
          </button>

          <div className="flex items-center justify-between">
            <button
              type="button"
              disabled={cardIndex === 0}
              onClick={() => {
                setCardIndex((i) => Math.max(0, i - 1));
                setFlipped(false);
              }}
              className="inline-flex items-center gap-1 rounded-lg border border-[var(--border-strong)] bg-[var(--surface)] px-3.5 py-2 text-[13px] font-medium disabled:opacity-50"
            >
              <ChevronLeft className="h-4 w-4" /> Previous
            </button>
            <button
              type="button"
              onClick={() => setFlipped((f) => !f)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--border-strong)] bg-[var(--canvas)] px-3.5 py-2 text-[13px] font-medium"
            >
              <RotateCcw className="h-3.5 w-3.5" /> Flip
            </button>
            <button
              type="button"
              disabled={cardIndex >= cards.length - 1}
              onClick={() => {
                setCardIndex((i) => Math.min(cards.length - 1, i + 1));
                setFlipped(false);
              }}
              className="inline-flex items-center gap-1 rounded-lg border border-[var(--border-strong)] bg-[var(--surface)] px-3.5 py-2 text-[13px] font-medium disabled:opacity-50"
            >
              Next <ChevronRight className="h-4 w-4" />
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
