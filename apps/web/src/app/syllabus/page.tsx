"use client";

import Link from "next/link";
import { useEffect, useState, type FormEvent } from "react";
import {
  AlertTriangle,
  BookOpen,
  CheckCircle2,
  FileText,
  LogIn,
  Trash2,
  Upload,
} from "lucide-react";
import type {
  Exam,
  StructuredSubject,
  SyllabusSummary,
} from "@prepai/shared-types";
import { prepAiClient } from "@/lib/api";
import { useAuth } from "@/lib/auth-context";

export default function SyllabusPage() {
  const { user, loading: authLoading } = useAuth();
  const [exams, setExams] = useState<Exam[]>([]);
  const [syllabuses, setSyllabuses] = useState<SyllabusSummary[]>([]);
  const [activeSyllabus, setActiveSyllabus] = useState<SyllabusSummary | null>(null);
  const [subjects, setSubjects] = useState<StructuredSubject[]>([]);

  const [title, setTitle] = useState("");
  const [examId, setExamId] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [uploading, setUploading] = useState(false);
  const [loadingTree, setLoadingTree] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    prepAiClient
      .listExams()
      .then(setExams)
      .catch(() => {});
  }, []);

  const refreshList = async (selectId?: string) => {
    if (!user) return;
    const list = await prepAiClient.listSyllabuses();
    setSyllabuses(list);
    const targetId = selectId ?? activeSyllabus?.id ?? list[0]?.id;
    if (targetId) {
      await loadSyllabusTree(targetId);
    } else {
      setActiveSyllabus(null);
      setSubjects([]);
    }
  };

  const loadSyllabusTree = async (syllabusId: string) => {
    setLoadingTree(true);
    setError(null);
    try {
      const detail = await prepAiClient.getSyllabusTopics(syllabusId);
      setActiveSyllabus(detail.syllabus);
      setSubjects(detail.subjects);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not load syllabus structure.");
    } finally {
      setLoadingTree(false);
    }
  };

  useEffect(() => {
    if (user) {
      refreshList().catch(() => {});
    } else {
      setSyllabuses([]);
      setActiveSyllabus(null);
      setSubjects([]);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user]);

  const handleUpload = async (e: FormEvent) => {
    e.preventDefault();
    if (!file || !title.trim()) {
      setError("Please provide both a syllabus title and a file.");
      return;
    }
    setUploading(true);
    setError(null);
    setNotice(null);

    try {
      const form = new FormData();
      form.append("title", title.trim());
      if (examId) form.append("examId", examId);
      form.append("file", file);

      const created = await prepAiClient.uploadSyllabus(form);
      setNotice(
        `Uploaded "${created.title}" (v${created.version}) — ${created.subjectCount} subject(s), ${created.topicCount} topic(s) extracted.`
      );
      setTitle("");
      setFile(null);
      setActiveSyllabus(created);
      setSubjects(created.subjects);
      await refreshList(created.id);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Syllabus upload failed.");
    } finally {
      setUploading(false);
    }
  };

  const handleToggleCompletion = async (
    subjectId: string,
    chapterId: string,
    topicId: string,
    currentPercent: number
  ) => {
    if (!activeSyllabus) return;
    const next = currentPercent >= 100 ? 0 : currentPercent >= 50 ? 100 : 50;
    try {
      const updated = await prepAiClient.updateSyllabusTopic(activeSyllabus.id, topicId, {
        subjectId,
        chapterId,
        completionPercent: next,
      });
      setSubjects((prev) =>
        prev.map((s) =>
          s.id !== subjectId
            ? s
            : {
                ...s,
                chapters: s.chapters.map((c) =>
                  c.id !== chapterId
                    ? c
                    : {
                        ...c,
                        topics: c.topics.map((t) => (t.id === topicId ? updated : t)),
                      }
                ),
              }
        )
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to update topic progress.");
    }
  };

  const handleDelete = async (syllabusId: string) => {
    setError(null);
    setNotice(null);
    try {
      await prepAiClient.deleteSyllabus(syllabusId);
      setNotice("Syllabus and uploaded file removed.");
      await refreshList();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to delete syllabus.");
    }
  };

  if (authLoading) {
    return <p className="text-[14px] text-[var(--ink-muted)]">Checking session...</p>;
  }

  if (!user) {
    return (
      <div className="surface-card max-w-xl space-y-4 p-8">
        <h1 className="font-display text-3xl text-[var(--ink)]">Sign in to upload syllabuses</h1>
        <p className="text-[14.5px] leading-relaxed text-[var(--ink-secondary)]">
          Uploaded PDFs, DOCX, PPTX, TXT, and scanned syllabus images are stored privately in your
          account and parsed into structured subjects, chapters, and topics with page references.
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
      <div>
        <h1 className="font-display text-3xl text-[var(--ink)] sm:text-4xl">My Syllabus</h1>
        <p className="mt-1 max-w-2xl text-[14.5px] text-[var(--ink-secondary)]">
          Upload PDF, DOCX, PPTX, TXT, or image files (max 50 MB). Original documents are versioned
          and preserved privately; extracted topics keep their source page references.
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

      {notice && (
        <div className="flex items-center gap-2 rounded-xl border border-[#b9dfc9] bg-[var(--success-soft)] px-4 py-3 text-[13.5px] text-[var(--success)]">
          <CheckCircle2 className="h-4 w-4 shrink-0" />
          <span>{notice}</span>
        </div>
      )}

      {/* Upload Form */}
      <form onSubmit={handleUpload} className="surface-card grid gap-4 p-6 md:grid-cols-12">
        <div className="md:col-span-4">
          <label
            htmlFor="syllabus-title"
            className="mb-1 block text-[12.5px] font-medium text-[var(--ink)]"
          >
            Syllabus Title
          </label>
          <input
            id="syllabus-title"
            type="text"
            required
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="e.g., SSC CGL Tier 1 Official"
            className="w-full rounded-lg border border-[var(--border-strong)] bg-[var(--surface)] px-3 py-2 text-[13.5px]"
          />
        </div>

        <div className="md:col-span-3">
          <label
            htmlFor="syllabus-exam"
            className="mb-1 block text-[12.5px] font-medium text-[var(--ink)]"
          >
            Linked Exam (optional)
          </label>
          <select
            id="syllabus-exam"
            value={examId}
            onChange={(e) => setExamId(e.target.value)}
            className="w-full rounded-lg border border-[var(--border-strong)] bg-[var(--surface)] px-3 py-2 text-[13.5px]"
          >
            <option value="">Custom / Unlinked</option>
            {exams.map((exam) => (
              <option key={exam.id} value={exam.id}>
                {exam.name}
              </option>
            ))}
          </select>
        </div>

        <div className="md:col-span-3">
          <label
            htmlFor="syllabus-file"
            className="mb-1 block text-[12.5px] font-medium text-[var(--ink)]"
          >
            Document File
          </label>
          <input
            id="syllabus-file"
            type="file"
            required
            accept=".pdf,.docx,.pptx,.txt,.png,.jpg,.jpeg,.webp"
            onChange={(e) => setFile(e.target.files?.[0] ?? null)}
            className="w-full rounded-lg border border-[var(--border-strong)] bg-[var(--canvas)] px-2.5 py-1.5 text-[12.5px]"
          />
        </div>

        <div className="flex items-end md:col-span-2">
          <button
            type="submit"
            disabled={uploading}
            className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg bg-[var(--accent)] px-4 py-2 text-[13.5px] font-medium text-white hover:bg-[var(--accent-hover)] disabled:opacity-60"
          >
            <Upload className="h-4 w-4" />
            <span>{uploading ? "Parsing..." : "Upload"}</span>
          </button>
        </div>
      </form>

      {/* Saved List + Extracted Tree */}
      <div className="grid gap-6 lg:grid-cols-3">
        <aside className="surface-card space-y-2 p-4">
          <h2 className="px-2 pb-2 text-[13px] font-semibold uppercase tracking-[0.05em] text-[var(--ink-muted)]">
            Uploaded Syllabuses ({syllabuses.length})
          </h2>
          {syllabuses.length === 0 ? (
            <p className="px-2 py-4 text-[13px] text-[var(--ink-muted)]">
              No syllabuses uploaded yet.
            </p>
          ) : (
            syllabuses.map((syl) => {
              const selected = activeSyllabus?.id === syl.id;
              return (
                <div
                  key={syl.id}
                  className={`rounded-lg border p-3 ${
                    selected
                      ? "border-[var(--accent)] bg-[var(--accent-soft)]/50"
                      : "border-[var(--border)] bg-[var(--surface)]"
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => loadSyllabusTree(syl.id)}
                    className="w-full text-left"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="truncate text-[13.5px] font-semibold text-[var(--ink)]">
                        {syl.title}
                      </span>
                      <span className="shrink-0 rounded bg-[var(--surface)] px-1.5 py-0.5 text-[10.5px] font-mono text-[var(--ink-muted)] border border-[var(--border)]">
                        v{syl.version}
                      </span>
                    </div>
                    <div className="mt-1 flex items-center justify-between text-[11.5px] text-[var(--ink-muted)]">
                      <span>
                        {syl.subjectCount} subj · {syl.topicCount} topics
                      </span>
                      <span className="capitalize">{syl.fileKind}</span>
                    </div>
                  </button>
                  <div className="mt-2 flex items-center justify-between border-t border-[var(--border)] pt-2 text-[11px]">
                    <span
                      className={
                        syl.status === "needs_ocr_review"
                          ? "font-semibold text-[var(--warning)]"
                          : "font-medium text-[var(--success)]"
                      }
                    >
                      {syl.status === "needs_ocr_review" ? "Needs OCR Review" : "Ready"}
                    </span>
                    <button
                      type="button"
                      onClick={() => handleDelete(syl.id)}
                      className="inline-flex items-center gap-1 text-[var(--ink-muted)] hover:text-[#a1300a]"
                    >
                      <Trash2 className="h-3 w-3" /> Delete
                    </button>
                  </div>
                </div>
              );
            })
          )}
        </aside>

        <section className="surface-card p-6 lg:col-span-2">
          {!activeSyllabus ? (
            <div className="py-12 text-center">
              <BookOpen className="mx-auto h-7 w-7 text-[var(--ink-muted)]" />
              <h2 className="mt-3 text-[15px] font-semibold text-[var(--ink)]">
                Select or upload a syllabus
              </h2>
              <p className="mt-1 text-[13px] text-[var(--ink-secondary)]">
                Structured subjects, chapters, topics, and page citations appear here.
              </p>
            </div>
          ) : loadingTree ? (
            <p className="py-8 text-[14px] text-[var(--ink-muted)]">Loading extracted topics...</p>
          ) : (
            <div className="space-y-5">
              <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[var(--border)] pb-4">
                <div>
                  <h2 className="text-[18px] font-semibold text-[var(--ink)]">
                    {activeSyllabus.title}
                  </h2>
                  <p className="mt-0.5 flex items-center gap-2 text-[12.5px] text-[var(--ink-muted)]">
                    <FileText className="h-3.5 w-3.5" />
                    <span>{activeSyllabus.sourceFileName}</span>
                    <span>· {activeSyllabus.pageCount} page(s)</span>
                    <span>· v{activeSyllabus.version}</span>
                  </p>
                </div>
                <span className="rounded-md bg-[var(--surface-subtle)] px-2.5 py-1 text-[11.5px] font-medium text-[var(--ink-secondary)]">
                  Click progress badge to cycle 0% → 50% → 100%
                </span>
              </div>

              {activeSyllabus.warnings.length > 0 && (
                <div className="rounded-lg border border-[#e7cba8] bg-[var(--warning-soft)] p-3 text-[12.5px] text-[var(--warning)] space-y-1">
                  {activeSyllabus.warnings.map((w, idx) => (
                    <p key={idx}>{w}</p>
                  ))}
                </div>
              )}

              {subjects.length === 0 ? (
                <p className="text-[13.5px] text-[var(--ink-secondary)]">
                  No topics were extracted from this document. PrepAI never invents missing syllabus
                  topics.
                </p>
              ) : (
                <div className="space-y-5">
                  {subjects.map((subj) => (
                    <div key={subj.id} className="space-y-3">
                      <div className="flex items-center justify-between">
                        <h3 className="text-[15.5px] font-semibold text-[var(--accent)]">
                          {subj.name}
                        </h3>
                        <span className="font-mono text-[11.5px] text-[var(--ink-muted)]">
                          p. {subj.sourcePages.join(", ")}
                        </span>
                      </div>

                      {subj.chapters.map((chap) => (
                        <div
                          key={chap.id}
                          className="rounded-xl border border-[var(--border)] bg-[var(--canvas)] p-4"
                        >
                          <div className="mb-2.5 flex items-center justify-between">
                            <h4 className="text-[13.5px] font-semibold text-[var(--ink)]">
                              {chap.title}
                            </h4>
                            <span className="font-mono text-[11px] text-[var(--ink-muted)]">
                              p. {chap.sourcePages.join(", ")}
                            </span>
                          </div>

                          <ul className="space-y-2">
                            {chap.topics.map((topic) => (
                              <li
                                key={topic.id}
                                className="flex flex-col justify-between gap-2 rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3.5 py-2.5 sm:flex-row sm:items-center"
                              >
                                <div className="min-w-0">
                                  <div className="text-[13.5px] font-medium text-[var(--ink)]">
                                    {topic.title}
                                  </div>
                                  {topic.subtopics.length > 0 && (
                                    <div className="mt-1 flex flex-wrap gap-1">
                                      {topic.subtopics.map((st) => (
                                        <span
                                          key={st}
                                          className="rounded bg-[var(--surface-subtle)] px-1.5 py-0.5 text-[11px] text-[var(--ink-secondary)]"
                                        >
                                          {st}
                                        </span>
                                      ))}
                                    </div>
                                  )}
                                </div>
                                <div className="flex shrink-0 items-center gap-2">
                                  <span className="font-mono text-[11px] text-[var(--ink-muted)]">
                                    p.{topic.sourcePages.join(",")}
                                  </span>
                                  <button
                                    type="button"
                                    onClick={() =>
                                      handleToggleCompletion(
                                        subj.id,
                                        chap.id,
                                        topic.id,
                                        topic.completionPercent
                                      )
                                    }
                                    className={`rounded-md px-2.5 py-1 text-[11.5px] font-semibold ${
                                      topic.completionPercent >= 100
                                        ? "bg-[var(--success-soft)] text-[var(--success)]"
                                        : topic.completionPercent >= 50
                                          ? "bg-[var(--accent-soft)] text-[var(--accent)]"
                                          : "bg-[var(--surface-subtle)] text-[var(--ink-secondary)]"
                                    }`}
                                  >
                                    {topic.completionPercent}%
                                  </button>
                                </div>
                              </li>
                            ))}
                          </ul>
                        </div>
                      ))}
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
