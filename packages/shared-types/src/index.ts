export type LanguageMode = "en" | "hi" | "hinglish";

export type DifficultyLevel = "beginner" | "intermediate" | "advanced";

export type ConversationSaveMode = "none" | "transcript" | "audio_transcript";

export type DocumentStatus =
  | "active"
  | "draft"
  | "processing"
  | "needs_ocr_review"
  | "ready"
  | "published"
  | "failed"
  | "archived";

export interface AuditFields {
  id: string;
  createdAt: string;
  updatedAt: string;
  createdBy: string;
  status: DocumentStatus;
  version: number;
}

export interface ApiErrorBody {
  code: string;
  message: string;
  request_id?: string;
}

export interface ApiErrorResponse {
  error: ApiErrorBody;
}

export interface HealthResponse {
  status: "ok" | "degraded";
  service: string;
  version: string;
  environment: string;
  timestamp: string;
}

export interface AppMetaResponse {
  appName: string;
  version: string;
  phase: number;
  supportedLanguages: Array<{
    code: LanguageMode;
    label: string;
    nativeLabel: string;
  }>;
  storageModes: Array<{
    mode: ConversationSaveMode;
    label: string;
    description: string;
    requiresRecordingConsent: boolean;
  }>;
  authConfigured: boolean;
  aiConfigured: boolean;
}

export interface VoiceConfigResponse {
  enabled: boolean;
  defaultSaveMode: ConversationSaveMode;
  maxSessionMinutes: number;
  tokenTtlSeconds: number;
  maxConcurrentSessions: number;
  audioStorageAllowed: boolean;
  transcriptStorageAllowed: boolean;
  supportedLanguages: LanguageMode[];
  liveModelConfigured: boolean;
  consentPolicyVersion: string;
}

export interface UserProfile extends AuditFields {
  email: string;
  displayName: string;
  preferredLanguage: LanguageMode;
  targetExamId?: string | null;
  targetExamDate?: string | null;
  dailyStudyMinutes: number;
  emailVerified?: boolean;
}

export interface UpdateUserProfileRequest {
  displayName?: string;
  preferredLanguage?: LanguageMode;
  targetExamId?: string | null;
  targetExamDate?: string | null;
  dailyStudyMinutes?: number;
}

export interface DeleteAccountResponse {
  deleted: boolean;
  uid: string;
  deletedDocuments: number;
}

export interface Exam extends AuditFields {
  name: string;
  conductingAuthority: string;
  category: string;
  languages: LanguageMode[];
  pattern: string;
  subjects: string[];
  stages: string[];
  totalMarks: number;
  negativeMarking: number;
  durationMinutes: number;
  difficulty: DifficultyLevel;
}

export interface SyllabusSummary extends AuditFields {
  ownerId: string;
  title: string;
  examId?: string | null;
  sourceDocumentId?: string | null;
  sourceFileName: string;
  storagePath: string;
  fileKind: string;
  pageCount: number;
  subjectCount: number;
  topicCount: number;
  ocrUsed: boolean;
  needsOcr: boolean;
  warnings: string[];
  previousVersionId?: string | null;
  isPublic: boolean;
}

export interface StructuredTopicItem {
  id: string;
  title: string;
  subtopics: string[];
  sourcePages: number[];
  sourceSnippet: string;
  completionPercent: number;
  version: number;
}

export interface StructuredChapter {
  id: string;
  title: string;
  sourcePages: number[];
  topics: StructuredTopicItem[];
}

export interface StructuredSubject {
  id: string;
  name: string;
  sourcePages: number[];
  chapters: StructuredChapter[];
}

export interface SyllabusDetailResponse extends SyllabusSummary {
  subjects: StructuredSubject[];
}

export interface SyllabusTopicsResponse {
  syllabus: SyllabusSummary;
  subjects: StructuredSubject[];
}

export interface UpdateTopicRequest {
  subjectId: string;
  chapterId: string;
  title?: string;
  subtopics?: string[];
  completionPercent?: number;
}

export interface FlashcardItem {
  front: string;
  back: string;
  hint: string;
}

export interface ContentSourceRef {
  syllabusId?: string;
  syllabusTitle?: string;
  chunkId?: string;
  subjectName?: string;
  chapterTitle?: string;
  topicTitle?: string;
  sourcePages: number[];
}

export interface GeneratedContentItem extends AuditFields {
  ownerId: string;
  cacheKey: string;
  syllabusId: string;
  examId?: string | null;
  subjectId: string;
  subjectName: string;
  chapterId: string;
  chapterTitle: string;
  topicId: string;
  topicTitle: string;
  kind: StudyMaterialKind;
  language: LanguageMode;
  difficulty: DifficultyLevel;
  content: string;
  flashcards: FlashcardItem[];
  sourceRefs: ContentSourceRef[];
  model: string;
  inputTokens: number;
  outputTokens: number;
  cached?: boolean;
}

export interface ContentGenerateRequest {
  syllabusId: string;
  topicId: string;
  kind: StudyMaterialKind;
  language: LanguageMode;
  difficulty: DifficultyLevel;
  forceRegenerate?: boolean;
}

export interface IndexSyllabusResponse {
  syllabusId: string;
  indexedChunks: number;
  skippedChunks: number;
  totalChunks: number;
  embeddingModel: string;
}

export interface SemanticSearchResponse {
  query: string;
  results: Array<{
    chunkId: string;
    text: string;
    score: number;
    metadata: Record<string, unknown>;
  }>;
}

export interface SyllabusTopic {
  id: string;
  syllabusId: string;
  subjectId: string;
  chapterId: string;
  title: string;
  subtopics: string[];
  sourcePages: number[];
  completionPercent: number;
}

export type StudyMaterialKind =
  | "detailed_explanation"
  | "short_notes"
  | "revision_notes"
  | "formula_sheet"
  | "comparison_table"
  | "summary"
  | "flashcards";

export type QuestionType =
  | "single_mcq"
  | "multi_mcq"
  | "true_false"
  | "fill_blank"
  | "match"
  | "short_answer"
  | "descriptive"
  | "numerical";

export type QuizMode =
  | "topic_quiz"
  | "chapter_quiz"
  | "subject_test"
  | "full_mock"
  | "custom";

export interface QuizQuestion {
  id: string;
  questionType: QuestionType;
  questionText: string;
  options: string[];
  subjectName: string;
  topicId: string;
  topicTitle: string;
  difficulty: DifficultyLevel;
  marks: number;
  negativeMarks: number;
  language: LanguageMode;
  sourceRef: Record<string, unknown>;
  version: number;
}

export interface QuizSummary extends AuditFields {
  ownerId: string;
  title: string;
  mode: QuizMode;
  examId?: string | null;
  syllabusId: string;
  language: LanguageMode;
  difficulty: DifficultyLevel;
  timed: boolean;
  durationMinutes: number;
  negativeMarkingEnabled: boolean;
  negativeMarks: number;
  marksPerQuestion: number;
  questionCount: number;
  rejectedCount: number;
  validationWarnings: string[];
  model: string;
  inputTokens: number;
  outputTokens: number;
}

export interface QuizDetailResponse extends QuizSummary {
  questions: QuizQuestion[];
}

export interface CreateQuizRequest {
  syllabusId: string;
  title: string;
  mode: QuizMode;
  topicIds?: string[];
  questionTypes: QuestionType[];
  questionCount: number;
  difficulty: DifficultyLevel;
  language: LanguageMode;
  timed: boolean;
  durationMinutes: number;
  marksPerQuestion: number;
  negativeMarks: number;
  negativeMarkingEnabled: boolean;
  randomize?: boolean;
}

export interface SubmitQuizRequest {
  answers: Record<string, string | string[]>;
  timeSpentSeconds: number;
  autoSubmitted?: boolean;
}

export interface GradedBreakdownEntry {
  subjectName: string;
  topicId?: string;
  topicTitle?: string;
  correct: number;
  incorrect: number;
  unattempted: number;
  total: number;
  score: number;
  maxScore: number;
  accuracyPercent: number;
}

export interface GradedQuestionResponse {
  questionId: string;
  questionText: string;
  questionType: QuestionType;
  options: string[];
  userAnswer: string | string[] | null | undefined;
  correctAnswer: string | string[];
  explanation: string;
  outcome: "correct" | "incorrect" | "unattempted";
  marksAwarded: number;
  subjectName: string;
  topicId: string;
  topicTitle: string;
}

export interface QuizAttemptSummary {
  id: string;
  quizId: string;
  quizTitle: string;
  mode: QuizMode;
  ownerId: string;
  totalScore: number;
  maxScore: number;
  correctCount: number;
  incorrectCount: number;
  unattemptedCount: number;
  accuracyPercent: number;
  timeSpentSeconds: number;
  subjectBreakdown: GradedBreakdownEntry[];
  topicBreakdown: GradedBreakdownEntry[];
  weakAreas: GradedBreakdownEntry[];
  suggestedNextSteps: string[];
  autoSubmitted: boolean;
  createdAt: string;
}

export interface QuizAttemptDetail extends QuizAttemptSummary {
  responses: GradedQuestionResponse[];
}

export type TutorMode = "chat" | "explain" | "hint" | "compare" | "evaluate_answer";

export interface TutorCitation {
  chunkId: string;
  topicTitle: string;
  sourcePages: number[];
  score: number;
}

export interface TutorConversation extends AuditFields {
  ownerId: string;
  title: string;
  examId?: string | null;
  syllabusId: string;
  syllabusTitle: string;
  subjectName: string;
  topicId: string;
  topicTitle: string;
  language: LanguageMode;
  messageCount: number;
  lastMessagePreview: string;
}

export interface TutorMessage {
  id: string;
  conversationId: string;
  ownerId: string;
  role: "user" | "assistant";
  mode: TutorMode;
  content: string;
  citations: TutorCitation[];
  model: string;
  inputTokens: number;
  outputTokens: number;
  createdAt: string;
}

export interface CreateTutorConversationRequest {
  title?: string;
  examId?: string;
  syllabusId?: string;
  topicId?: string;
  language: LanguageMode;
}

export interface SendTutorMessageRequest {
  content: string;
  mode: TutorMode;
}

export interface VoiceSessionRequest {
  examId?: string;
  syllabusId?: string;
  topicId?: string;
  language: LanguageMode;
  saveMode: ConversationSaveMode;
  recordingConsentAccepted?: boolean;
  consentPolicyVersion?: string;
}

export interface VoiceSessionSummary {
  sessionId: string;
  ownerId?: string;
  examId?: string | null;
  syllabusId?: string;
  topicId?: string;
  language: LanguageMode;
  saveMode: ConversationSaveMode;
  topicTitle?: string;
  status?: string;
  recordingConsentGranted?: boolean;
  consentPolicyVersion?: string;
  startedAt: string;
  endedAt?: string | null;
  durationSeconds?: number;
  transcriptCount?: number;
  hasTranscript: boolean;
  hasAudio: boolean;
}

export interface VoiceTokenResponse {
  sessionId: string;
  token: string;
  model: string;
  apiVersion: string;
  expiresAt: string;
}

export interface VoiceTranscriptTurn {
  id: string;
  role: "user" | "assistant";
  text: string;
  createdAt: string;
}

export interface VoiceHistoryDetailResponse {
  session: VoiceSessionSummary;
  transcripts: VoiceTranscriptTurn[];
}

export interface DashboardSummary {
  hasPersistedData: boolean;
  selectedExamName: string | null;
  selectedSyllabusName: string | null;
  overallCompletionPercent: number | null;
  studyMinutesToday: number | null;
  learningStreakDays: number | null;
  weakTopicsCount: number | null;
  upcomingRevisionsCount: number | null;
  profile?: UserProfile | null;
  phaseNote: string;
}

export interface WeakTopicEntry {
  topicId: string;
  topicTitle: string;
  subjectName: string;
  correct: number;
  total: number;
  accuracyPercent: number;
}

export interface SubjectPerformanceEntry {
  subjectName: string;
  correct: number;
  total: number;
  accuracyPercent: number;
}

export interface AccuracyTrendEntry {
  attemptId: string;
  quizTitle: string;
  accuracyPercent: number;
  totalScore: number;
  maxScore: number;
  createdAt: string;
}

export interface AnalyticsSummary {
  hasData: boolean;
  totalAttempts: number;
  averageAccuracyPercent: number | null;
  totalTimeSpentSeconds: number;
  syllabusesCount: number;
  pendingRevisionsCount: number;
  completedRevisionsCount: number;
  voiceSessionsCount: number;
  weakTopics: WeakTopicEntry[];
  subjectPerformance: SubjectPerformanceEntry[];
  accuracyTrend: AccuracyTrendEntry[];
}

export interface StudyPlanItem {
  topicId: string;
  topicTitle: string;
  subjectName: string;
  allocatedMinutes: number;
  priority: "high" | "normal";
  activity: string;
}

export interface StudyPlanDay {
  dayNumber: number;
  date: string;
  items: StudyPlanItem[];
}

export interface StudyPlan {
  id: string;
  ownerId: string;
  title: string;
  syllabusId: string;
  syllabusTitle: string;
  days: number;
  dailyStudyMinutes: number;
  weakTopicsPrioritized: number;
  schedule: StudyPlanDay[];
  createdAt: string;
}

export interface GenerateStudyPlanRequest {
  syllabusId: string;
  title?: string;
  days?: number;
  dailyStudyMinutes?: number;
}

export interface RevisionTask {
  id: string;
  ownerId: string;
  syllabusId: string;
  topicId: string;
  topicTitle: string;
  subjectName: string;
  dueDate: string;
  intervalDays: number;
  easeFactor: number;
  repetitions: number;
  status: "pending" | "completed";
}

