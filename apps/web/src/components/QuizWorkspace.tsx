"use client";

import Link from "next/link";
import { useEffect, useRef, useState, type FormEvent } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  Flag,
  LogIn,
  Play,
  Sparkles,
  Trophy,
  XCircle,
} from "lucide-react";
import type {
  DifficultyLevel,
  Exam,
  LanguageMode,
  QuestionType,
  QuizAttemptDetail,
  QuizAttemptSummary,
  QuizDetailResponse,
  QuizMode,
  QuizSummary,
  StructuredSubject,
  SyllabusSummary,
} from "@prepai/shared-types";
import { prepAiClient } from "@/lib/api";
import { useAuth } from "@/lib/auth-context";

const QUESTION_TYPE_OPTIONS: Array<{ value: QuestionType; label: string }> = [
  { value: "single_mcq", label: "Single MCQ" },
  { value: "multi_mcq", label: "Multi MCQ" },
  { value: "true_false", label: "True / False" },
  { value: "fill_blank", label: "Fill Blank" },
  { value: "numerical", label: "Numerical" },
];

export function QuizWorkspace({ defaultMode }: { defaultMode: "practice" | "mock" }) {
  const { user, loading: authLoading } = useAuth();
  const isMock = defaultMode === "mock";

  const [exams, setExams] = useState<Exam[]>([]);
  const [syllabuses, setSyllabuses] = useState<SyllabusSummary[]>([]);
  const [syllabusId, setSyllabusId] = useState("");
  const [subjects, setSubjects] = useState<StructuredSubject[]>([]);
  const [selectedTopicId, setSelectedTopicId] = useState("");

  const [title, setTitle] = useState(isMock ? "Full-Length Mock Test" : "Practice Drill");
  const [mode, setMode] = useState<QuizMode>(isMock ? "full_mock" : "topic_quiz");
  const [language, setLanguage] = useState<LanguageMode>("en");
  const [difficulty, setDifficulty] = useState<DifficultyLevel>("intermediate");
  const [questionCount, setQuestionCount] = useState(isMock ? 15 : 5);
  const [questionTypes, setQuestionTypes] = useState<QuestionType[]>(
    isMock ? ["single_mcq", "numerical"] : ["single_mcq", "true_false"]
  );
  const [timed, setTimed] = useState(true);
  const [durationMinutes, setDurationMinutes] = useState(isMock ? 60 : 10);
  const [marksPerQuestion, setMarksPerQuestion] = useState(isMock ? 2 : 1);
  const [negativeMarks, setNegativeMarks] = useState(isMock ? 0.5 : 0.25);
  const [negativeMarkingEnabled, setNegativeMarkingEnabled] = useState(true);
  const [randomize, setRandomize] = useState(isMock);

  const [savedQuizzes, setSavedQuizzes] = useState<QuizSummary[]>([]);
  const [attempts, setAttempts] = useState<QuizAttemptSummary[]>([]);

  const [activeQuiz, setActiveQuiz] = useState<QuizDetailResponse | null>(null);
  const [currentIdx, setCurrentIdx] = useState(0);
  const [answers, setAnswers] = useState<Record<string, string | string[]>>({});
  const [markedReview, setMarkedReview] = useState<Set<string>>(new Set());
  const [secondsLeft, setSecondsLeft] = useState<number | null>(null);
  const startedAtRef = useRef<number>(0);

  const [result, setResult] = useState<QuizAttemptDetail | null>(null);
  const [creating, setCreating] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    prepAiClient
      .listExams()
      .then(setExams)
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
    prepAiClient.listQuizzes().then(setSavedQuizzes).catch(() => {});
    prepAiClient.listQuizAttempts().then(setAttempts).catch(() => {});
  }, [user]);

  useEffect(() => {
    if (!user || !syllabusId) return;
    prepAiClient
      .getSyllabusTopics(syllabusId)
      .then((res) => {
        setSubjects(res.subjects);
        const linkedExam = exams.find((e) => e.id === res.syllabus.examId);
        if (isMock && linkedExam) {
          setDurationMinutes(linkedExam.durationMinutes);
          setNegativeMarks(linkedExam.negativeMarking);
        }
      })
      .catch(() => {});
  }, [user, syllabusId, exams, isMock]);

  // Countdown timer with automatic submission on timeout
  useEffect(() => {
    if (!activeQuiz || !activeQuiz.timed || secondsLeft === null || result) return;
    if (secondsLeft <= 0) {
      void handleSubmit(true);
      return;
    }
    const timer = setTimeout(() => setSecondsLeft((s) => (s !== null ? s - 1 : null)), 1000);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeQuiz, secondsLeft, result]);

  const flatTopics = subjects.flatMap((s) =>
    s.chapters.flatMap((c) => c.topics.map((t) => ({ id: t.id, label: `${s.name} · ${t.title}` })))
  );

  const toggleType = (qType: QuestionType) => {
    setQuestionTypes((prev) =>
      prev.includes(qType) ? (prev.length > 1 ? prev.filter((x) => x !== qType) : prev) : [...prev, qType]
    );
  };

  const startQuizRunner = (quiz: QuizDetailResponse) => {
    setActiveQuiz(quiz);
    setResult(null);
    setCurrentIdx(0);
    setAnswers({});
    setMarkedReview(new Set());
    setSecondsLeft(quiz.timed ? quiz.durationMinutes * 60 : null);
    startedAtRef.current = Date.now();
  };

  const handleCreate = async (e: FormEvent) => {
    e.preventDefault();
    if (!syllabusId) return;
    setCreating(true);
    setError(null);
    try {
      const created = await prepAiClient.createQuiz({
        syllabusId,
        title: title.trim(),
        mode,
        topicIds: selectedTopicId ? [selectedTopicId] : [],
        questionTypes,
        questionCount,
        difficulty,
        language,
        timed,
        durationMinutes,
        marksPerQuestion,
        negativeMarks,
        negativeMarkingEnabled,
        randomize,
      });
      setSavedQuizzes((prev) => [created, ...prev]);
      startQuizRunner(created);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not generate quiz.");
    } finally {
      setCreating(false);
    }
  };

  const handleSubmit = async (autoSubmitted = false) => {
    if (!activeQuiz || submitting) return;
    setSubmitting(true);
    setError(null);
    const spent = Math.max(1, Math.round((Date.now() - startedAtRef.current) / 1000));
    try {
      const graded = await prepAiClient.submitQuiz(activeQuiz.id, {
        answers,
        timeSpentSeconds: spent,
        autoSubmitted,
      });
      setResult(graded);
      setActiveQuiz(null);
      setAttempts((prev) => [graded, ...prev]);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Quiz submission failed.");
    } finally {
      setSubmitting(false);
    }
  };

  if (authLoading) {
    return <p className="text-[14px] text-[var(--ink-muted)]">Checking session...</p>;
  }

  if (!user) {
    return (
      <div className="surface-card max-w-xl space-y-4 p-8">
        <h1 className="font-display text-3xl text-[var(--ink)]">
          Sign in for {isMock ? "Mock Tests" : "Practice Quizzes"}
        </h1>
        <p className="text-[14.5px] leading-relaxed text-[var(--ink-secondary)]">
          Generate syllabus-grounded {isMock ? "timed mock examinations" : "practice drills"} with
          server-verified scoring, negative marking, weak-area detection, and answer explanations.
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

  // --- Active Quiz Runner View ---
  if (activeQuiz && activeQuiz.questions.length > 0) {
    const q = activeQuiz.questions[currentIdx];
    const currentAns = answers[q.id];
    const formatTime = (sec: number) =>
      `${String(Math.floor(sec / 60)).padStart(2, "0")}:${String(sec % 60).padStart(2, "0")}`;

    return (
      <div className="space-y-5">
        <div className="surface-card flex flex-wrap items-center justify-between gap-3 px-5 py-3.5">
          <div>
            <h1 className="text-[16px] font-semibold text-[var(--ink)]">{activeQuiz.title}</h1>
            <p className="text-[12px] text-[var(--ink-muted)]">
              Question {currentIdx + 1} of {activeQuiz.questions.length} · +{q.marks} / -
              {activeQuiz.negativeMarkingEnabled ? q.negativeMarks : 0} marks
            </p>
          </div>
          <div className="flex items-center gap-3">
            {secondsLeft !== null && (
              <span
                className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 font-mono text-[13px] font-semibold ${
                  secondsLeft < 60
                    ? "bg-[var(--warning-soft)] text-[var(--warning)]"
                    : "bg-[var(--surface-subtle)] text-[var(--ink)]"
                }`}
              >
                <Clock className="h-4 w-4" />
                {formatTime(secondsLeft)}
              </span>
            )}
            <button
              type="button"
              disabled={submitting}
              onClick={() => handleSubmit(false)}
              className="rounded-lg bg-[var(--accent)] px-4 py-1.5 text-[13px] font-medium text-white hover:bg-[var(--accent-hover)] disabled:opacity-60"
            >
              {submitting ? "Scoring..." : "Submit Test"}
            </button>
          </div>
        </div>

        <div className="grid gap-5 lg:grid-cols-4">
          <div className="surface-card space-y-5 p-6 lg:col-span-3">
            <div className="flex items-center justify-between text-[12px] text-[var(--ink-muted)]">
              <span>
                {q.subjectName} · {q.topicTitle}
              </span>
              <span className="rounded bg-[var(--surface-subtle)] px-2 py-0.5 uppercase font-semibold">
                {q.questionType.replace("_", " ")}
              </span>
            </div>

            <p className="text-[17px] font-medium leading-relaxed text-[var(--ink)]">
              {q.questionText}
            </p>

            {q.questionType === "single_mcq" || q.questionType === "true_false" ? (
              <div className="space-y-2.5">
                {q.options.map((opt) => {
                  const selected = currentAns === opt;
                  return (
                    <button
                      key={opt}
                      type="button"
                      onClick={() => setAnswers((prev) => ({ ...prev, [q.id]: opt }))}
                      className={`w-full rounded-lg border px-4 py-3 text-left text-[14px] ${
                        selected
                          ? "border-[var(--accent)] bg-[var(--accent-soft)] font-medium text-[var(--accent)]"
                          : "border-[var(--border)] bg-[var(--surface)] hover:bg-[var(--surface-subtle)]"
                      }`}
                    >
                      {opt}
                    </button>
                  );
                })}
              </div>
            ) : q.questionType === "multi_mcq" ? (
              <div className="space-y-2.5">
                {q.options.map((opt) => {
                  const arr = Array.isArray(currentAns) ? currentAns : [];
                  const selected = arr.includes(opt);
                  return (
                    <label
                      key={opt}
                      className={`flex cursor-pointer items-center gap-3 rounded-lg border px-4 py-3 text-[14px] ${
                        selected
                          ? "border-[var(--accent)] bg-[var(--accent-soft)]"
                          : "border-[var(--border)] bg-[var(--surface)]"
                      }`}
                    >
                      <input
                        type="checkbox"
                        checked={selected}
                        onChange={() =>
                          setAnswers((prev) => {
                            const prevArr = Array.isArray(prev[q.id]) ? (prev[q.id] as string[]) : [];
                            return {
                              ...prev,
                              [q.id]: prevArr.includes(opt)
                                ? prevArr.filter((x) => x !== opt)
                                : [...prevArr, opt],
                            };
                          })
                        }
                        className="accent-[var(--accent)]"
                      />
                      <span>{opt}</span>
                    </label>
                  );
                })}
              </div>
            ) : (
              <input
                type="text"
                value={typeof currentAns === "string" ? currentAns : ""}
                onChange={(e) => setAnswers((prev) => ({ ...prev, [q.id]: e.target.value }))}
                placeholder={
                  q.questionType === "numerical" ? "Enter numeric value..." : "Type your answer..."
                }
                className="w-full rounded-lg border border-[var(--border-strong)] bg-[var(--surface)] px-4 py-2.5 text-[14px]"
              />
            )}

            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--border)] pt-4">
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() =>
                    setMarkedReview((prev) => {
                      const next = new Set(prev);
                      if (next.has(q.id)) next.delete(q.id);
                      else next.add(q.id);
                      return next;
                    })
                  }
                  className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-[12.5px] font-medium ${
                    markedReview.has(q.id)
                      ? "border-[#e7cba8] bg-[var(--warning-soft)] text-[var(--warning)]"
                      : "border-[var(--border-strong)] text-[var(--ink-secondary)]"
                  }`}
                >
                  <Flag className="h-3.5 w-3.5" />
                  <span>{markedReview.has(q.id) ? "Marked" : "Mark for Review"}</span>
                </button>
                <button
                  type="button"
                  onClick={() =>
                    setAnswers((prev) => {
                      const next = { ...prev };
                      delete next[q.id];
                      return next;
                    })
                  }
                  className="rounded-lg border border-[var(--border)] px-3 py-1.5 text-[12.5px] text-[var(--ink-muted)]"
                >
                  Clear
                </button>
              </div>
              <div className="flex gap-2">
                <button
                  type="button"
                  disabled={currentIdx === 0}
                  onClick={() => setCurrentIdx((i) => Math.max(0, i - 1))}
                  className="rounded-lg border border-[var(--border-strong)] px-3.5 py-1.5 text-[13px] disabled:opacity-50"
                >
                  Previous
                </button>
                <button
                  type="button"
                  disabled={currentIdx >= activeQuiz.questions.length - 1}
                  onClick={() =>
                    setCurrentIdx((i) => Math.min(activeQuiz.questions.length - 1, i + 1))
                  }
                  className="rounded-lg bg-[var(--accent)] px-3.5 py-1.5 text-[13px] font-medium text-white disabled:opacity-50"
                >
                  Next
                </button>
              </div>
            </div>
          </div>

          <aside className="surface-card space-y-3 p-4">
            <div className="text-[12px] font-semibold uppercase tracking-[0.05em] text-[var(--ink-muted)]">
              Question Palette
            </div>
            <div className="grid grid-cols-5 gap-2">
              {activeQuiz.questions.map((item, idx) => {
                const answered = Boolean(
                  answers[item.id] &&
                    (Array.isArray(answers[item.id])
                      ? (answers[item.id] as string[]).length > 0
                      : String(answers[item.id]).trim() !== "")
                );
                const flagged = markedReview.has(item.id);
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setCurrentIdx(idx)}
                    className={`rounded-md py-1.5 text-[12px] font-semibold border ${
                      idx === currentIdx
                        ? "border-[var(--accent)] ring-2 ring-[var(--accent-soft)]"
                        : "border-transparent"
                    } ${
                      flagged
                        ? "bg-[var(--warning-soft)] text-[var(--warning)]"
                        : answered
                          ? "bg-[var(--success-soft)] text-[var(--success)]"
                          : "bg-[var(--surface-subtle)] text-[var(--ink-secondary)]"
                    }`}
                  >
                    {idx + 1}
                  </button>
                );
              })}
            </div>
          </aside>
        </div>
      </div>
    );
  }

  // --- Result Analysis View ---
  if (result) {
    return (
      <div className="space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="font-display text-3xl text-[var(--ink)]">Result Analysis</h1>
            <p className="text-[14px] text-[var(--ink-secondary)]">
              {result.quizTitle} {result.autoSubmitted ? "(Auto-submitted on timeout)" : ""}
            </p>
          </div>
          <button
            type="button"
            onClick={() => setResult(null)}
            className="rounded-lg border border-[var(--border-strong)] bg-[var(--surface)] px-4 py-2 text-[13px] font-medium"
          >
            Back to {isMock ? "Mock Tests" : "Quizzes"}
          </button>
        </div>

        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
          {[
            { label: "Total Score", value: `${result.totalScore} / ${result.maxScore}` },
            { label: "Accuracy", value: `${result.accuracyPercent}%` },
            { label: "Correct", value: String(result.correctCount) },
            { label: "Incorrect", value: String(result.incorrectCount) },
            { label: "Time Spent", value: `${result.timeSpentSeconds}s` },
          ].map((k) => (
            <div key={k.label} className="surface-card p-4">
              <div className="text-[12px] text-[var(--ink-muted)]">{k.label}</div>
              <div className="mt-1 text-[22px] font-semibold text-[var(--ink)]">{k.value}</div>
            </div>
          ))}
        </div>

        {result.suggestedNextSteps.length > 0 && (
          <div className="surface-card p-5 space-y-2">
            <h2 className="text-[14.5px] font-semibold text-[var(--ink)]">Suggested Next Steps</h2>
            <ul className="list-disc pl-5 text-[13.5px] text-[var(--ink-secondary)] space-y-1">
              {result.suggestedNextSteps.map((s, idx) => (
                <li key={idx}>{s}</li>
              ))}
            </ul>
          </div>
        )}

        <div className="space-y-3">
          <h2 className="text-[15px] font-semibold text-[var(--ink)]">Answer Explanations</h2>
          {result.responses.map((r, i) => (
            <div key={r.questionId} className="surface-card space-y-2 p-5">
              <div className="flex items-start justify-between gap-3">
                <div className="text-[14px] font-medium text-[var(--ink)]">
                  Q{i + 1}. {r.questionText}
                </div>
                <span
                  className={`inline-flex shrink-0 items-center gap-1 rounded px-2 py-0.5 text-[11.5px] font-semibold ${
                    r.outcome === "correct"
                      ? "bg-[var(--success-soft)] text-[var(--success)]"
                      : r.outcome === "incorrect"
                        ? "bg-[var(--warning-soft)] text-[var(--warning)]"
                        : "bg-[var(--surface-subtle)] text-[var(--ink-muted)]"
                  }`}
                >
                  {r.outcome === "correct" ? (
                    <CheckCircle2 className="h-3.5 w-3.5" />
                  ) : r.outcome === "incorrect" ? (
                    <XCircle className="h-3.5 w-3.5" />
                  ) : null}
                  {r.marksAwarded > 0 ? `+${r.marksAwarded}` : r.marksAwarded}
                </span>
              </div>
              <div className="text-[12.5px] text-[var(--ink-secondary)]">
                Your answer:{" "}
                <strong>
                  {Array.isArray(r.userAnswer) ? r.userAnswer.join(", ") : r.userAnswer || "—"}
                </strong>{" "}
                · Correct:{" "}
                <strong className="text-[var(--success)]">
                  {Array.isArray(r.correctAnswer) ? r.correctAnswer.join(", ") : r.correctAnswer}
                </strong>
              </div>
              <p className="rounded-lg bg-[var(--canvas)] p-3 text-[13px] text-[var(--ink-secondary)]">
                {r.explanation}
              </p>
            </div>
          ))}
        </div>
      </div>
    );
  }

  // --- Builder + Library View ---
  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-display text-3xl text-[var(--ink)] sm:text-4xl">
          {isMock ? "Mock Tests" : "Practice Quizzes"}
        </h1>
        <p className="mt-1 max-w-2xl text-[14.5px] text-[var(--ink-secondary)]">
          Exam-pattern question generation with validation, negative marking, auto-submit timer,
          and server-side scoring.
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

      <form onSubmit={handleCreate} className="surface-card space-y-4 p-6">
        <div className="grid gap-4 md:grid-cols-12">
          <div className="md:col-span-4">
            <label className="mb-1 block text-[12px] font-medium text-[var(--ink)]">Title</label>
            <input
              type="text"
              required
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              className="w-full rounded-lg border border-[var(--border-strong)] px-3 py-2 text-[13px]"
            />
          </div>
          <div className="md:col-span-4">
            <label className="mb-1 block text-[12px] font-medium text-[var(--ink)]">Syllabus</label>
            <select
              value={syllabusId}
              onChange={(e) => setSyllabusId(e.target.value)}
              className="w-full rounded-lg border border-[var(--border-strong)] px-3 py-2 text-[13px]"
            >
              <option value="">Select syllabus</option>
              {syllabuses.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.title}
                </option>
              ))}
            </select>
          </div>
          <div className="md:col-span-4">
            <label className="mb-1 block text-[12px] font-medium text-[var(--ink)]">
              Topic (optional — blank for multi-topic)
            </label>
            <select
              value={selectedTopicId}
              onChange={(e) => setSelectedTopicId(e.target.value)}
              className="w-full rounded-lg border border-[var(--border-strong)] px-3 py-2 text-[13px]"
            >
              <option value="">All syllabus topics</option>
              {flatTopics.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.label}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="grid gap-4 sm:grid-cols-3 lg:grid-cols-6">
          <div>
            <label className="mb-1 block text-[12px] font-medium">Mode</label>
            <select
              value={mode}
              onChange={(e) => setMode(e.target.value as QuizMode)}
              className="w-full rounded-lg border border-[var(--border-strong)] px-2.5 py-2 text-[12.5px]"
            >
              <option value="topic_quiz">Topic Quiz</option>
              <option value="chapter_quiz">Chapter Quiz</option>
              <option value="subject_test">Subject Test</option>
              <option value="full_mock">Full Mock</option>
              <option value="custom">Custom</option>
            </select>
          </div>
          <div>
            <label className="mb-1 block text-[12px] font-medium">Questions</label>
            <input
              type="number"
              min={1}
              max={50}
              value={questionCount}
              onChange={(e) => setQuestionCount(Number(e.target.value))}
              className="w-full rounded-lg border border-[var(--border-strong)] px-2.5 py-2 text-[12.5px]"
            />
          </div>
          <div>
            <label className="mb-1 block text-[12px] font-medium">Minutes</label>
            <input
              type="number"
              min={1}
              max={240}
              value={durationMinutes}
              onChange={(e) => setDurationMinutes(Number(e.target.value))}
              className="w-full rounded-lg border border-[var(--border-strong)] px-2.5 py-2 text-[12.5px]"
            />
          </div>
          <div>
            <label className="mb-1 block text-[12px] font-medium">+ Marks</label>
            <input
              type="number"
              step="0.25"
              min={0.25}
              value={marksPerQuestion}
              onChange={(e) => setMarksPerQuestion(Number(e.target.value))}
              className="w-full rounded-lg border border-[var(--border-strong)] px-2.5 py-2 text-[12.5px]"
            />
          </div>
          <div>
            <label className="mb-1 block text-[12px] font-medium">- Negative</label>
            <input
              type="number"
              step="0.25"
              min={0}
              value={negativeMarks}
              onChange={(e) => setNegativeMarks(Number(e.target.value))}
              className="w-full rounded-lg border border-[var(--border-strong)] px-2.5 py-2 text-[12.5px]"
            />
          </div>
          <div>
            <label className="mb-1 block text-[12px] font-medium">Language</label>
            <select
              value={language}
              onChange={(e) => setLanguage(e.target.value as LanguageMode)}
              className="w-full rounded-lg border border-[var(--border-strong)] px-2.5 py-2 text-[12.5px]"
            >
              <option value="en">English</option>
              <option value="hi">हिन्दी</option>
              <option value="hinglish">Hinglish</option>
            </select>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {QUESTION_TYPE_OPTIONS.map((opt) => (
            <button
              key={opt.value}
              type="button"
              onClick={() => toggleType(opt.value)}
              className={`rounded-md border px-2.5 py-1 text-[12px] font-medium ${
                questionTypes.includes(opt.value)
                  ? "border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]"
                  : "border-[var(--border)] text-[var(--ink-secondary)]"
              }`}
            >
              {opt.label}
            </button>
          ))}
          <select
            value={difficulty}
            onChange={(e) => setDifficulty(e.target.value as DifficultyLevel)}
            className="ml-auto rounded-md border border-[var(--border-strong)] px-2.5 py-1 text-[12px]"
          >
            <option value="beginner">Beginner</option>
            <option value="intermediate">Intermediate</option>
            <option value="advanced">Advanced</option>
          </select>
        </div>

        <div className="flex flex-wrap items-center gap-5 text-[12.5px] text-[var(--ink-secondary)]">
          <label className="flex items-center gap-1.5">
            <input type="checkbox" checked={timed} onChange={(e) => setTimed(e.target.checked)} />
            Timed test
          </label>
          <label className="flex items-center gap-1.5">
            <input
              type="checkbox"
              checked={negativeMarkingEnabled}
              onChange={(e) => setNegativeMarkingEnabled(e.target.checked)}
            />
            Negative marking
          </label>
          <label className="flex items-center gap-1.5">
            <input
              type="checkbox"
              checked={randomize}
              onChange={(e) => setRandomize(e.target.checked)}
            />
            Randomize order
          </label>
          <button
            type="submit"
            disabled={creating || !syllabusId}
            className="ml-auto inline-flex items-center gap-2 rounded-lg bg-[var(--accent)] px-4 py-2 text-[13.5px] font-medium text-white hover:bg-[var(--accent-hover)] disabled:opacity-60"
          >
            <Sparkles className="h-4 w-4" />
            <span>{creating ? "Generating..." : isMock ? "Generate Mock Test" : "Generate Quiz"}</span>
          </button>
        </div>
      </form>

      <div className="grid gap-6 lg:grid-cols-2">
        <section className="surface-card space-y-3 p-5">
          <h2 className="text-[14.5px] font-semibold text-[var(--ink)]">
            Saved Quizzes ({savedQuizzes.length})
          </h2>
          {savedQuizzes.length === 0 ? (
            <p className="text-[13px] text-[var(--ink-muted)]">No quizzes generated yet.</p>
          ) : (
            savedQuizzes.map((qz) => (
              <div
                key={qz.id}
                className="flex items-center justify-between gap-3 rounded-lg border border-[var(--border)] p-3"
              >
                <div>
                  <div className="text-[13.5px] font-semibold text-[var(--ink)]">{qz.title}</div>
                  <div className="text-[11.5px] text-[var(--ink-muted)]">
                    {qz.questionCount} Qs · {qz.durationMinutes}m · {qz.difficulty}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => prepAiClient.getQuiz(qz.id).then(startQuizRunner)}
                  className="inline-flex items-center gap-1 rounded-lg border border-[var(--border-strong)] px-3 py-1.5 text-[12px] font-medium hover:border-[var(--accent)] hover:text-[var(--accent)]"
                >
                  <Play className="h-3.5 w-3.5" /> Start
                </button>
              </div>
            ))
          )}
        </section>

        <section className="surface-card space-y-3 p-5">
          <h2 className="flex items-center gap-2 text-[14.5px] font-semibold text-[var(--ink)]">
            <Trophy className="h-4 w-4 text-[var(--accent)]" />
            Past Attempts ({attempts.length})
          </h2>
          {attempts.length === 0 ? (
            <p className="text-[13px] text-[var(--ink-muted)]">No completed attempts yet.</p>
          ) : (
            attempts.map((att) => (
              <button
                key={att.id}
                type="button"
                onClick={() => prepAiClient.getQuizAttempt(att.id).then(setResult)}
                className="flex w-full items-center justify-between rounded-lg border border-[var(--border)] p-3 text-left hover:bg-[var(--surface-subtle)]"
              >
                <div>
                  <div className="text-[13.5px] font-semibold text-[var(--ink)]">
                    {att.quizTitle}
                  </div>
                  <div className="text-[11.5px] text-[var(--ink-muted)]">
                    Accuracy {att.accuracyPercent}% · {att.correctCount}C/{att.incorrectCount}I/
                    {att.unattemptedCount}U
                  </div>
                </div>
                <span className="font-mono text-[13px] font-semibold text-[var(--accent)]">
                  {att.totalScore}/{att.maxScore}
                </span>
              </button>
            ))
          )}
        </section>
      </div>
    </div>
  );
}
