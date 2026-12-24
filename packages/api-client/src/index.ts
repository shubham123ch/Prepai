import type {
  ApiErrorResponse,
  AppMetaResponse,
  ContentGenerateRequest,
  CreateQuizRequest,
  CreateTutorConversationRequest,
  DashboardSummary,
  DeleteAccountResponse,
  Exam,
  GeneratedContentItem,
  HealthResponse,
  IndexSyllabusResponse,
  QuizAttemptDetail,
  QuizAttemptSummary,
  QuizDetailResponse,
  QuizSummary,
  SemanticSearchResponse,
  SendTutorMessageRequest,
  StructuredTopicItem,
  SubmitQuizRequest,
  SyllabusDetailResponse,
  SyllabusSummary,
  SyllabusTopicsResponse,
  TutorConversation,
  TutorMessage,
  UpdateTopicRequest,
  UpdateUserProfileRequest,
  UserProfile,
  VoiceConfigResponse,
  VoiceHistoryDetailResponse,
  VoiceSessionRequest,
  VoiceSessionSummary,
  VoiceTokenResponse,
  AnalyticsSummary,
  GenerateStudyPlanRequest,
  RevisionTask,
  StudyPlan,
} from "@prepai/shared-types";

export class PrepAiApiError extends Error {
  public readonly status: number;
  public readonly code: string;
  public readonly requestId?: string;

  constructor(status: number, code: string, message: string, requestId?: string) {
    super(message);
    this.name = "PrepAiApiError";
    this.status = status;
    this.code = code;
    this.requestId = requestId;
  }
}

export interface PrepAiClientOptions {
  baseUrl: string;
  getAccessToken?: () => Promise<string | null> | string | null;
  fetchImpl?: typeof fetch;
}

export class PrepAiClient {
  private readonly baseUrl: string;
  private readonly getAccessToken?: () => Promise<string | null> | string | null;
  private readonly fetchImpl: typeof fetch;

  constructor(options: PrepAiClientOptions) {
    this.baseUrl = options.baseUrl.replace(/\/+$/, "");
    this.getAccessToken = options.getAccessToken;
    this.fetchImpl = options.fetchImpl ?? globalThis.fetch.bind(globalThis);
  }

  private async request<T>(path: string, init: RequestInit = {}): Promise<T> {
    const headers = new Headers(init.headers);
    const isFormData = typeof FormData !== "undefined" && init.body instanceof FormData;
    if (!headers.has("Content-Type") && init.body && !isFormData) {
      headers.set("Content-Type", "application/json");
    }

    if (this.getAccessToken) {
      const token = await this.getAccessToken();
      if (token) {
        headers.set("Authorization", `Bearer ${token}`);
      }
    }

    const res = await this.fetchImpl(`${this.baseUrl}${path}`, {
      ...init,
      headers,
    });

    if (!res.ok) {
      let code = "HTTP_ERROR";
      let message = `Request failed with status ${res.status}`;
      let requestId: string | undefined;

      try {
        const body = (await res.json()) as Partial<ApiErrorResponse> & { detail?: string };
        if (body.error?.code) {
          code = body.error.code;
          message = body.error.message;
          requestId = body.error.request_id;
        } else if (typeof body.detail === "string") {
          message = body.detail;
        }
      } catch {
        // Ignore non-JSON error bodies
      }

      throw new PrepAiApiError(res.status, code, message, requestId);
    }

    return (await res.json()) as T;
  }

  public getHealth(): Promise<HealthResponse> {
    return this.request<HealthResponse>("/health");
  }

  public getMeta(): Promise<AppMetaResponse> {
    return this.request<AppMetaResponse>("/api/v1/meta");
  }

  public getVoiceConfig(): Promise<VoiceConfigResponse> {
    return this.request<VoiceConfigResponse>("/api/v1/voice/config");
  }

  public getMe(): Promise<UserProfile> {
    return this.request<UserProfile>("/api/v1/users/me");
  }

  public updateMe(payload: UpdateUserProfileRequest): Promise<UserProfile> {
    return this.request<UserProfile>("/api/v1/users/me", {
      method: "PATCH",
      body: JSON.stringify(payload),
    });
  }

  public deleteMe(): Promise<DeleteAccountResponse> {
    return this.request<DeleteAccountResponse>("/api/v1/users/me", {
      method: "DELETE",
    });
  }

  public listExams(category?: string): Promise<Exam[]> {
    const qs = category ? `?category=${encodeURIComponent(category)}` : "";
    return this.request<Exam[]>(`/api/v1/exams${qs}`);
  }

  public getExam(examId: string): Promise<Exam> {
    return this.request<Exam>(`/api/v1/exams/${encodeURIComponent(examId)}`);
  }

  public listSyllabuses(): Promise<SyllabusSummary[]> {
    return this.request<SyllabusSummary[]>("/api/v1/syllabus");
  }

  public getSyllabusTopics(syllabusId: string): Promise<SyllabusTopicsResponse> {
    return this.request<SyllabusTopicsResponse>(
      `/api/v1/syllabus/${encodeURIComponent(syllabusId)}/topics`
    );
  }

  public uploadSyllabus(formData: FormData): Promise<SyllabusDetailResponse> {
    return this.request<SyllabusDetailResponse>("/api/v1/syllabus/upload", {
      method: "POST",
      body: formData,
    });
  }

  public indexSyllabus(syllabusId: string): Promise<IndexSyllabusResponse> {
    return this.request<IndexSyllabusResponse>(
      `/api/v1/syllabus/${encodeURIComponent(syllabusId)}/index`,
      { method: "POST" }
    );
  }

  public updateSyllabusTopic(
    syllabusId: string,
    topicId: string,
    payload: UpdateTopicRequest
  ): Promise<StructuredTopicItem> {
    return this.request<StructuredTopicItem>(
      `/api/v1/syllabus/${encodeURIComponent(syllabusId)}/topics/${encodeURIComponent(topicId)}`,
      {
        method: "PATCH",
        body: JSON.stringify(payload),
      }
    );
  }

  public deleteSyllabus(syllabusId: string): Promise<{ deleted: boolean; id: string }> {
    return this.request<{ deleted: boolean; id: string }>(
      `/api/v1/syllabus/${encodeURIComponent(syllabusId)}`,
      { method: "DELETE" }
    );
  }

  public generateContent(payload: ContentGenerateRequest): Promise<GeneratedContentItem> {
    return this.request<GeneratedContentItem>("/api/v1/content/generate", {
      method: "POST",
      body: JSON.stringify(payload),
    });
  }

  public listContent(params?: {
    syllabusId?: string;
    topicId?: string;
    kind?: string;
  }): Promise<GeneratedContentItem[]> {
    const sp = new URLSearchParams();
    if (params?.syllabusId) sp.set("syllabusId", params.syllabusId);
    if (params?.topicId) sp.set("topicId", params.topicId);
    if (params?.kind) sp.set("kind", params.kind);
    const qs = sp.toString();
    return this.request<GeneratedContentItem[]>(`/api/v1/content${qs ? `?${qs}` : ""}`);
  }

  public searchContent(
    q: string,
    syllabusId?: string,
    topK = 5
  ): Promise<SemanticSearchResponse> {
    const sp = new URLSearchParams({ q, topK: String(topK) });
    if (syllabusId) sp.set("syllabusId", syllabusId);
    return this.request<SemanticSearchResponse>(`/api/v1/content/search?${sp.toString()}`);
  }

  public deleteContent(contentId: string): Promise<{ deleted: boolean; id: string }> {
    return this.request<{ deleted: boolean; id: string }>(
      `/api/v1/content/${encodeURIComponent(contentId)}`,
      { method: "DELETE" }
    );
  }

  public createQuiz(payload: CreateQuizRequest): Promise<QuizDetailResponse> {
    return this.request<QuizDetailResponse>("/api/v1/quizzes", {
      method: "POST",
      body: JSON.stringify(payload),
    });
  }

  public listQuizzes(): Promise<QuizSummary[]> {
    return this.request<QuizSummary[]>("/api/v1/quizzes");
  }

  public getQuiz(quizId: string): Promise<QuizDetailResponse> {
    return this.request<QuizDetailResponse>(`/api/v1/quizzes/${encodeURIComponent(quizId)}`);
  }

  public submitQuiz(quizId: string, payload: SubmitQuizRequest): Promise<QuizAttemptDetail> {
    return this.request<QuizAttemptDetail>(
      `/api/v1/quizzes/${encodeURIComponent(quizId)}/submit`,
      {
        method: "POST",
        body: JSON.stringify(payload),
      }
    );
  }

  public listQuizAttempts(): Promise<QuizAttemptSummary[]> {
    return this.request<QuizAttemptSummary[]>("/api/v1/quiz-attempts");
  }

  public getQuizAttempt(attemptId: string): Promise<QuizAttemptDetail> {
    return this.request<QuizAttemptDetail>(
      `/api/v1/quiz-attempts/${encodeURIComponent(attemptId)}`
    );
  }

  public createTutorConversation(
    payload: CreateTutorConversationRequest
  ): Promise<TutorConversation> {
    return this.request<TutorConversation>("/api/v1/tutor/conversations", {
      method: "POST",
      body: JSON.stringify(payload),
    });
  }

  public listTutorConversations(q?: string): Promise<TutorConversation[]> {
    const qs = q ? `?q=${encodeURIComponent(q)}` : "";
    return this.request<TutorConversation[]>(`/api/v1/tutor/conversations${qs}`);
  }

  public getTutorConversation(
    conversationId: string
  ): Promise<{ conversation: TutorConversation; messages: TutorMessage[] }> {
    return this.request<{ conversation: TutorConversation; messages: TutorMessage[] }>(
      `/api/v1/tutor/conversations/${encodeURIComponent(conversationId)}`
    );
  }

  public sendTutorMessage(
    conversationId: string,
    payload: SendTutorMessageRequest
  ): Promise<{ userMessage: TutorMessage; assistantMessage: TutorMessage }> {
    return this.request<{ userMessage: TutorMessage; assistantMessage: TutorMessage }>(
      `/api/v1/tutor/conversations/${encodeURIComponent(conversationId)}/messages`,
      {
        method: "POST",
        body: JSON.stringify(payload),
      }
    );
  }

  public deleteTutorConversation(
    conversationId: string
  ): Promise<{ deleted: boolean; id: string }> {
    return this.request<{ deleted: boolean; id: string }>(
      `/api/v1/tutor/conversations/${encodeURIComponent(conversationId)}`,
      { method: "DELETE" }
    );
  }

  public getDashboard(): Promise<DashboardSummary> {
    return this.request<DashboardSummary>("/api/v1/dashboard");
  }

  public createVoiceSession(payload: VoiceSessionRequest): Promise<VoiceSessionSummary> {
    return this.request<VoiceSessionSummary>("/api/v1/voice/sessions", {
      method: "POST",
      body: JSON.stringify(payload),
    });
  }

  public mintVoiceToken(sessionId: string): Promise<VoiceTokenResponse> {
    return this.request<VoiceTokenResponse>(
      `/api/v1/voice/sessions/${encodeURIComponent(sessionId)}/token`,
      { method: "POST" }
    );
  }

  public appendVoiceTranscript(
    sessionId: string,
    role: "user" | "assistant",
    text: string
  ): Promise<{ persisted: boolean; id?: string; reason?: string }> {
    return this.request<{ persisted: boolean; id?: string; reason?: string }>(
      `/api/v1/voice/sessions/${encodeURIComponent(sessionId)}/transcripts`,
      {
        method: "POST",
        body: JSON.stringify({ role, text }),
      }
    );
  }

  public completeVoiceSession(
    sessionId: string,
    durationSeconds: number
  ): Promise<VoiceSessionSummary> {
    return this.request<VoiceSessionSummary>(
      `/api/v1/voice/sessions/${encodeURIComponent(sessionId)}/complete`,
      {
        method: "POST",
        body: JSON.stringify({ durationSeconds }),
      }
    );
  }

  public listVoiceHistory(q?: string): Promise<VoiceSessionSummary[]> {
    const qs = q ? `?q=${encodeURIComponent(q)}` : "";
    return this.request<VoiceSessionSummary[]>(`/api/v1/voice/history${qs}`);
  }

  public getVoiceHistoryDetail(sessionId: string): Promise<VoiceHistoryDetailResponse> {
    return this.request<VoiceHistoryDetailResponse>(
      `/api/v1/voice/history/${encodeURIComponent(sessionId)}`
    );
  }

  public deleteVoiceHistory(
    sessionId: string
  ): Promise<{ deleted: boolean; sessionId: string; deletedRecordings: number }> {
    return this.request<{ deleted: boolean; sessionId: string; deletedRecordings: number }>(
      `/api/v1/voice/history/${encodeURIComponent(sessionId)}`,
      { method: "DELETE" }
    );
  }

  public getAnalytics(): Promise<AnalyticsSummary> {
    return this.request<AnalyticsSummary>("/api/v1/analytics");
  }

  public listStudyPlans(): Promise<StudyPlan[]> {
    return this.request<StudyPlan[]>("/api/v1/study-plans");
  }

  public generateStudyPlan(
    payload: GenerateStudyPlanRequest
  ): Promise<{ plan: StudyPlan; revisionTasksCreated: number }> {
    return this.request<{ plan: StudyPlan; revisionTasksCreated: number }>(
      "/api/v1/study-plans/generate",
      {
        method: "POST",
        body: JSON.stringify(payload),
      }
    );
  }

  public deleteStudyPlan(planId: string): Promise<{ deleted: boolean; id: string }> {
    return this.request<{ deleted: boolean; id: string }>(
      `/api/v1/study-plans/${encodeURIComponent(planId)}`,
      { method: "DELETE" }
    );
  }

  public listRevisionTasks(): Promise<RevisionTask[]> {
    return this.request<RevisionTask[]>("/api/v1/revision-tasks");
  }

  public reviewRevisionTask(taskId: string, quality: number): Promise<RevisionTask> {
    return this.request<RevisionTask>(
      `/api/v1/revision-tasks/${encodeURIComponent(taskId)}/review`,
      {
        method: "POST",
        body: JSON.stringify({ quality }),
      }
    );
  }
}

export function createPrepAiClient(options: PrepAiClientOptions): PrepAiClient {
  return new PrepAiClient(options);
}
