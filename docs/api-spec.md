# PrepAI — API Contract (`/api/v1`)

All protected endpoints require `Authorization: Bearer <FIREBASE_ID_TOKEN>`.
Standard error envelope:
```json
{
  "error": {
    "code": "string",
    "message": "string",
    "request_id": "string"
  }
}
```

## Health & Metadata (Public)
- `GET /health` — Service liveness probe
- `GET /api/v1/meta` — App name, version, phase, supported languages, storage modes (non-secret)

## Authentication & Profile
- `GET /api/v1/users/me`
- `PATCH /api/v1/users/me`
- `DELETE /api/v1/users/me`

## Examinations & Syllabus
- `GET /api/v1/exams`
- `GET /api/v1/exams/{examId}`
- `POST /api/v1/syllabus/upload`
- `GET /api/v1/syllabus/{syllabusId}`
- `GET /api/v1/syllabus/{syllabusId}/topics`

## Study Content
- `POST /api/v1/content/generate`
- `GET /api/v1/content/{contentId}`
- `GET /api/v1/content/search`

## Quizzes & Mock Tests
- `POST /api/v1/quizzes`
- `GET /api/v1/quizzes/{quizId}`
- `POST /api/v1/quizzes/{quizId}/submit`
- `GET /api/v1/quiz-attempts`

## Study Planner
- `POST /api/v1/study-plans/generate`
- `GET /api/v1/study-plans`
- `PATCH /api/v1/study-plans/{planId}`

## Voice Tutor (Gemini Live)
- `GET /api/v1/voice/config`
- `POST /api/v1/voice/sessions`
- `POST /api/v1/voice/sessions/{sessionId}/token`
- `GET /api/v1/voice/sessions/{sessionId}`
- `POST /api/v1/voice/sessions/{sessionId}/consent`
- `POST /api/v1/voice/sessions/{sessionId}/transcripts`
- `POST /api/v1/voice/sessions/{sessionId}/complete`
- `GET /api/v1/voice/history`
- `GET /api/v1/voice/history/{sessionId}`
- `DELETE /api/v1/voice/history/{sessionId}`
- `POST /api/v1/voice/history/{sessionId}/audio-url`

## Dashboard & Analytics
- `GET /api/v1/dashboard`
- `GET /api/v1/progress`
- `GET /api/v1/analytics/performance`
- `GET /api/v1/analytics/weak-topics`

> **Phase 1 Status:** `/health`, `/api/v1/meta`, and `/api/v1/voice/config` return live configuration metadata. Protected feature routes are scaffolded with strict Pydantic validation and fail-closed `401 Unauthorized` / `501 Not Implemented` phase guards until their respective phases are implemented.
