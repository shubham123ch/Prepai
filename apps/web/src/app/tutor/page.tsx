"use client";

import Link from "next/link";
import { useEffect, useState, type FormEvent } from "react";
import {
  AlertTriangle,
  LogIn,
  MessageSquarePlus,
  Search,
  Send,
  Trash2,
} from "lucide-react";
import type {
  LanguageMode,
  StructuredSubject,
  SyllabusSummary,
  TutorConversation,
  TutorMessage,
  TutorMode,
} from "@prepai/shared-types";
import { prepAiClient } from "@/lib/api";
import { useAuth } from "@/lib/auth-context";

const TUTOR_MODES: Array<{ value: TutorMode; label: string }> = [
  { value: "chat", label: "Q&A" },
  { value: "explain", label: "Explain" },
  { value: "hint", label: "Hint Only" },
  { value: "compare", label: "Compare" },
  { value: "evaluate_answer", label: "Evaluate Answer" },
];

export default function AITutorPage() {
  const { user, loading: authLoading } = useAuth();
  const [syllabuses, setSyllabuses] = useState<SyllabusSummary[]>([]);
  const [syllabusId, setSyllabusId] = useState("");
  const [subjects, setSubjects] = useState<StructuredSubject[]>([]);
  const [topicId, setTopicId] = useState("");
  const [language, setLanguage] = useState<LanguageMode>("hinglish");

  const [conversations, setConversations] = useState<TutorConversation[]>([]);
  const [search, setSearch] = useState("");
  const [activeConv, setActiveConv] = useState<TutorConversation | null>(null);
  const [messages, setMessages] = useState<TutorMessage[]>([]);

  const [mode, setMode] = useState<TutorMode>("chat");
  const [draft, setDraft] = useState("");
  const [sending, setSending] = useState(false);
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadConversations = async (q?: string) => {
    if (!user) return;
    const list = await prepAiClient.listTutorConversations(q);
    setConversations(list);
  };

  useEffect(() => {
    if (!user) return;
    prepAiClient
      .listSyllabuses()
      .then((list) => {
        setSyllabuses(list);
        if (list[0]) setSyllabusId((prev) => prev || list[0].id);
      })
      .catch(() => {});
    void loadConversations().catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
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
        setTopicId(res.subjects[0]?.chapters[0]?.topics[0]?.id ?? "");
      })
      .catch(() => {});
  }, [user, syllabusId]);

  const flatTopics = subjects.flatMap((s) =>
    s.chapters.flatMap((c) => c.topics.map((t) => ({ id: t.id, label: `${s.name} · ${t.title}` })))
  );

  const handleCreateConversation = async () => {
    setCreating(true);
    setError(null);
    try {
      const conv = await prepAiClient.createTutorConversation({
        syllabusId: syllabusId || undefined,
        topicId: topicId || undefined,
        language,
      });
      setConversations((prev) => [conv, ...prev]);
      setActiveConv(conv);
      setMessages([]);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not start conversation.");
    } finally {
      setCreating(false);
    }
  };

  const openConversation = async (id: string) => {
    setError(null);
    try {
      const detail = await prepAiClient.getTutorConversation(id);
      setActiveConv(detail.conversation);
      setMessages(detail.messages);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not open conversation.");
    }
  };

  const handleSend = async (e: FormEvent) => {
    e.preventDefault();
    if (!draft.trim() || sending) return;
    setSending(true);
    setError(null);
    try {
      let convId = activeConv?.id;
      if (!convId) {
        const created = await prepAiClient.createTutorConversation({
          syllabusId: syllabusId || undefined,
          topicId: topicId || undefined,
          language,
        });
        setConversations((prev) => [created, ...prev]);
        setActiveConv(created);
        convId = created.id;
      }
      const res = await prepAiClient.sendTutorMessage(convId, {
        content: draft.trim(),
        mode,
      });
      setMessages((prev) => [...prev, res.userMessage, res.assistantMessage]);
      setDraft("");
      void loadConversations(search || undefined);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not send message.");
    } finally {
      setSending(false);
    }
  };

  const handleDelete = async (id: string) => {
    try {
      await prepAiClient.deleteTutorConversation(id);
      setConversations((prev) => prev.filter((c) => c.id !== id));
      if (activeConv?.id === id) {
        setActiveConv(null);
        setMessages([]);
      }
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
        <h1 className="font-display text-3xl text-[var(--ink)]">Sign in for AI Tutor</h1>
        <p className="text-[14.5px] leading-relaxed text-[var(--ink-secondary)]">
          Ask syllabus-grounded questions, request hints, compare concepts, and evaluate your
          answers in English, हिन्दी, or Hinglish with source citations.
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
    <div className="grid gap-5 lg:grid-cols-12">
      {/* Sidebar: New session & history */}
      <aside className="surface-card flex flex-col gap-4 p-4 lg:col-span-4">
        <div className="space-y-2.5 border-b border-[var(--border)] pb-4">
          <div className="text-[12px] font-semibold uppercase tracking-[0.05em] text-[var(--ink-muted)]">
            New Study Session
          </div>
          <select
            value={syllabusId}
            onChange={(e) => setSyllabusId(e.target.value)}
            className="w-full rounded-lg border border-[var(--border-strong)] bg-[var(--surface)] px-2.5 py-2 text-[12.5px]"
          >
            <option value="">General (no syllabus linked)</option>
            {syllabuses.map((s) => (
              <option key={s.id} value={s.id}>
                {s.title}
              </option>
            ))}
          </select>
          {flatTopics.length > 0 && (
            <select
              value={topicId}
              onChange={(e) => setTopicId(e.target.value)}
              className="w-full rounded-lg border border-[var(--border-strong)] bg-[var(--surface)] px-2.5 py-2 text-[12.5px]"
            >
              <option value="">All syllabus topics</option>
              {flatTopics.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.label}
                </option>
              ))}
            </select>
          )}
          <div className="flex gap-2">
            <select
              value={language}
              onChange={(e) => setLanguage(e.target.value as LanguageMode)}
              className="rounded-lg border border-[var(--border-strong)] bg-[var(--surface)] px-2.5 py-1.5 text-[12.5px]"
            >
              <option value="en">English</option>
              <option value="hi">हिन्दी</option>
              <option value="hinglish">Hinglish</option>
            </select>
            <button
              type="button"
              disabled={creating}
              onClick={handleCreateConversation}
              className="flex flex-1 items-center justify-center gap-1.5 rounded-lg bg-[var(--accent)] px-3 py-1.5 text-[12.5px] font-medium text-white hover:bg-[var(--accent-hover)]"
            >
              <MessageSquarePlus className="h-3.5 w-3.5" />
              <span>{creating ? "Starting..." : "New Chat"}</span>
            </button>
          </div>
        </div>

        <div className="relative">
          <Search className="pointer-events-none absolute left-2.5 top-2 h-3.5 w-3.5 text-[var(--ink-muted)]" />
          <input
            type="text"
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              void loadConversations(e.target.value);
            }}
            placeholder="Search saved chats..."
            className="w-full rounded-lg border border-[var(--border)] bg-[var(--canvas)] py-1.5 pl-8 pr-2.5 text-[12.5px]"
          />
        </div>

        <div className="space-y-2 max-h-96 overflow-y-auto">
          {conversations.length === 0 ? (
            <p className="px-1 text-[12.5px] text-[var(--ink-muted)]">No conversations yet.</p>
          ) : (
            conversations.map((c) => (
              <div
                key={c.id}
                className={`rounded-lg border p-2.5 ${
                  activeConv?.id === c.id
                    ? "border-[var(--accent)] bg-[var(--accent-soft)]/50"
                    : "border-[var(--border)]"
                }`}
              >
                <button
                  type="button"
                  onClick={() => openConversation(c.id)}
                  className="w-full text-left"
                >
                  <div className="truncate text-[13px] font-semibold text-[var(--ink)]">
                    {c.title}
                  </div>
                  <div className="mt-0.5 flex justify-between text-[11px] text-[var(--ink-muted)]">
                    <span>{c.language.toUpperCase()}</span>
                    <span>{c.messageCount} msg</span>
                  </div>
                </button>
                <div className="mt-1.5 flex justify-end">
                  <button
                    type="button"
                    onClick={() => handleDelete(c.id)}
                    className="inline-flex items-center gap-1 text-[11px] text-[var(--ink-muted)] hover:text-[#a1300a]"
                  >
                    <Trash2 className="h-3 w-3" /> Delete
                  </button>
                </div>
              </div>
            ))
          )}
        </div>
      </aside>

      {/* Main chat pane */}
      <section className="surface-card flex min-h-[540px] flex-col lg:col-span-8">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border)] px-5 py-3.5">
          <div>
            <h1 className="text-[15.5px] font-semibold text-[var(--ink)]">
              {activeConv?.title ?? "AI Tutor"}
            </h1>
            <p className="text-[12px] text-[var(--ink-muted)]">
              {activeConv
                ? `${activeConv.topicTitle || "General"} · ${activeConv.language.toUpperCase()}`
                : "Distinguishes [From Syllabus] facts from [Supplementary] explanations."}
            </p>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {TUTOR_MODES.map((m) => (
              <button
                key={m.value}
                type="button"
                aria-pressed={mode === m.value}
                onClick={() => setMode(m.value)}
                className={`rounded-md border px-2.5 py-1 text-[11.5px] font-medium ${
                  mode === m.value
                    ? "border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]"
                    : "border-[var(--border)] text-[var(--ink-secondary)]"
                }`}
              >
                {m.label}
              </button>
            ))}
          </div>
        </div>

        {error && (
          <div
            role="alert"
            className="mx-5 mt-3 flex items-start gap-2 rounded-lg border border-[#e7cba8] bg-[var(--warning-soft)] px-3.5 py-2.5 text-[12.5px] text-[var(--warning)]"
          >
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        <div className="flex-1 space-y-4 overflow-y-auto p-5">
          {messages.length === 0 ? (
            <div className="flex h-full flex-col items-center justify-center text-center py-12">
              <p className="text-[14.5px] font-medium text-[var(--ink)]">
                Ask anything about your selected topic
              </p>
              <p className="mt-1 max-w-md text-[13px] text-[var(--ink-muted)]">
                Try switching mode to <strong>Hint Only</strong> when solving practice questions or{" "}
                <strong>Evaluate Answer</strong> to get feedback on your written response.
              </p>
            </div>
          ) : (
            messages.map((m) => (
              <div
                key={m.id}
                className={`flex flex-col ${m.role === "user" ? "items-end" : "items-start"}`}
              >
                <div
                  className={`max-w-[85%] rounded-xl px-4 py-3 text-[13.5px] leading-relaxed whitespace-pre-wrap ${
                    m.role === "user"
                      ? "bg-[var(--accent)] text-white"
                      : "border border-[var(--border)] bg-[var(--canvas)] text-[var(--ink)]"
                  }`}
                >
                  {m.content}
                </div>
                {m.role === "assistant" && m.citations.length > 0 && (
                  <div className="mt-1.5 flex flex-wrap gap-1.5">
                    {m.citations.map((c) => (
                      <span
                        key={c.chunkId}
                        className="rounded border border-[var(--border)] bg-[var(--surface)] px-2 py-0.5 font-mono text-[10.5px] text-[var(--ink-muted)]"
                      >
                        {c.topicTitle} (p.{c.sourcePages.join(",") || "—"})
                      </span>
                    ))}
                  </div>
                )}
              </div>
            ))
          )}
        </div>

        <form onSubmit={handleSend} className="flex gap-2.5 border-t border-[var(--border)] p-4">
          <input
            type="text"
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            placeholder={
              mode === "evaluate_answer"
                ? "Paste your answer for evaluation..."
                : mode === "hint"
                  ? "Describe the question you want a hint for..."
                  : "Ask your tutor a question..."
            }
            className="flex-1 rounded-lg border border-[var(--border-strong)] bg-[var(--surface)] px-3.5 py-2 text-[13.5px]"
          />
          <button
            type="submit"
            disabled={sending || !draft.trim()}
            className="inline-flex items-center gap-1.5 rounded-lg bg-[var(--accent)] px-4 py-2 text-[13px] font-medium text-white hover:bg-[var(--accent-hover)] disabled:opacity-60"
          >
            <Send className="h-4 w-4" />
            <span>{sending ? "Sending..." : "Send"}</span>
          </button>
        </form>
      </section>
    </div>
  );
}
