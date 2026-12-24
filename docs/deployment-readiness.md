# PrepAI — Security Audit & Production Deployment Readiness

## 1. Security & Privacy Controls Verified
- **Fail-Closed Auth:** All user endpoints require a verified Firebase Auth ID token (`verify_id_token`); unauthenticated requests return `401 AUTH_REQUIRED`.
- **Firestore & Storage Rules:** Verified via Vitest against the Firebase Emulator Suite (`7/7` tests passing):
  - Private user subcollections (`profile`, `progress`, `studyPlans`, `revisionTasks`) enforce `request.auth.uid == userId` and immutable ownership fields.
  - Server-owned collections (`quizAttempts`, `voiceSessions`, `generatedNotes`, `generatedFlashcards`, `generatedQuestions`, `quizzes`, `aiConversations`, `adminUsers`, `voiceUsage`) block all client writes (`allow write: if false`).
  - Firebase Storage defaults to private owner-only paths and rejects unauthenticated reads/writes.
- **Prompt-Injection Hardening (`apps/api/app/ai/security.py`):**
  - Untrusted syllabus chunks and student messages are sanitized and fenced inside `<untrusted_data>` blocks with explicit data-only system instructions.
  - Backend voice tool calls (`apps/api/app/voice/tools.py`) use a strict allowlist (`ALLOWED_VOICE_TOOLS`) scoped to the verified `ownerId`; the AI model never queries Firestore directly.
- **Voice Privacy Defaults:**
  - Default `saveMode` is `none` (zero persistence).
  - `audio_transcript` requires explicit recording consent separate from OS microphone permission and is disabled by default (`VOICE_ENABLE_AUDIO_STORAGE=false`).
  - Ephemeral Gemini Live tokens (`v1beta` `auth_tokens.create`, `uses=1`) are never logged, and `GEMINI_API_KEY` never leaves the backend.
- **HTTP Security Headers (`apps/api/app/main.py`):** `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: strict-origin-when-cross-origin`, and `X-Request-ID`.

## 2. Cost & Rate-Limit Controls
- **Content Caching:** `FirestoreContentRepository` deduplicates study materials and flashcards by `(syllabusId, topicId, kind, language, difficulty)` (`make_cache_key`) before calling Gemini.
- **Voice Concurrency & Rate Limits:** Configurable via `VOICE_MAX_CONCURRENT_SESSIONS` and `RATE_LIMIT_VOICE_SESSIONS` in `apps/api/app/core/config.py`.
- **Token Tracking:** `inputTokens` and `outputTokens` are recorded on generated content, quizzes, and tutor responses for usage monitoring.

## 3. Production Deployment Checklist (When Moving Beyond Local Emulator)
1. **Firebase Project (`dev` / `staging` / `prod`):**
   - Enable Email/Password + Google Sign-In in Firebase Auth and add production domains.
   - Deploy `firestore.rules`, `firestore.indexes.json`, and `storage.rules` via `firebase deploy --only firestore,storage`.
2. **Backend (Cloud Run):**
   - Store `GEMINI_API_KEY` (`AIza...` from Google AI Studio) in Google Cloud Secret Manager and mount as an env var on Cloud Run.
   - Set `FIREBASE_PROJECT_ID`, `CORS_ORIGINS`, `GEMINI_TEXT_MODEL=gemini-3.8-flash`, `EMBEDDING_MODEL=gemini-embedding-001`, `GEMINI_LIVE_MODEL=gemini-live-1`, `GEMINI_API_VERSION=v1beta`.
   - Unset all `*_EMULATOR_HOST` variables in Cloud Run.
3. **Web (Cloud Run / Firebase Hosting):**
   - Configure `NEXT_PUBLIC_FIREBASE_*` and `API_BACKEND_ORIGIN` (internal Cloud Run URL for `/backend/*` rewrites).
4. **Mobile (Expo / EAS):**
   - Build native dev/production binaries (`eas build --profile development` / `production`) for 16 kHz / 24 kHz PCM voice streaming.
