# PrepAI — Gemini Live Voice Tutor Architecture

## 1. Verified Official Documentation Findings (December 2026)
Verified against current Google AI Studio Live API docs before implementation:
- **Models (configurable via env, never hardcoded in UI):**
  - `gemini-4-live` (preview, released Dec 2, 2026) — latest low-latency Live model (128K input context, 64K output limit).
  - `gemini-3.8-live` (stable, released Sep 15, 2026) — stable fallback option when non-preview GA stability is required (128K/131K input, 64K/65K output).
- **API Version & Auth:**
  - Ephemeral client tokens use `v1beta` (`POST /v1beta/auth_tokens`).
  - Browser and mobile clients must **never** receive the permanent `GEMINI_API_KEY`. The FastAPI backend mints a short-lived, single-session ephemeral token (`VOICE_TOKEN_TTL_SECONDS=60`).
  - Pin the API version (`GEMINI_API_VERSION=v1beta`) and SDK (`google-genai`) explicitly in backend config.
- **Audio Format & Streaming:**
  - Input: raw 16-bit PCM at **16 kHz** (recommended 20–40 ms chunks).
  - Output: raw 16-bit PCM at **24 kHz**.
  - Automatic Voice Activity Detection (VAD) enabled by default (500–800 ms silence duration).
  - Supports barge-in / conversation interruption and live captions/transcripts.
- **Tool Calling:**
  - Non-blocking (`NON_BLOCKING`) async function calling is supported so the tutor can keep conversing while the backend executes validated user-scoped tools.
- **Session Limits:**
  - Audio-only sessions: up to ~15 minutes (`VOICE_SESSION_MAX_MINUTES=15`), ~10 minutes per raw connection unless session compression/resumption is enabled.
  - Note: verify session resumption compatibility with ephemeral tokens during Phase 7 acceptance testing.

## 2. Secure Connection Flow
1. Student selects exam, syllabus topic, language (`en`, `hi`, `hinglish`), and **conversation storage mode** (`none`, `transcript`, `audio_transcript`).
2. If `audio_transcript` is chosen, client presents a separate, explicit audio recording consent dialog (policy version + timestamp captured).
3. Client calls `POST /api/v1/voice/sessions` with Firebase ID token.
4. Backend verifies auth, checks rate limits & concurrent session caps (`VOICE_MAX_CONCURRENT_SESSIONS=2`), stores session metadata (and consent record if granted).
5. Client calls `POST /api/v1/voice/sessions/{sessionId}/token`; backend mints a short-lived ephemeral token scoped to the configured Live model and syllabus system instructions. Token is never logged.
6. Client opens WebSocket directly to Gemini Live API using the ephemeral token (with text fallback if mic/audio is unavailable).
7. Tool calls (`get_current_topic`, `get_topic_explanation`, `search_saved_notes`, `get_topic_questions`, `get_student_weak_topics`, `create_practice_quiz`, `evaluate_student_answer`, `save_bookmark`, `get_revision_tasks`) are routed back through authorized FastAPI endpoints—the model never accesses Firestore directly.
8. On completion, backend marks session ended, persists usage metrics, and saves transcripts/audio **strictly according to the user's selected mode**.

## 3. Conversation Storage Modes
| Mode | Stored Data | Consent Requirement | User Controls |
| --- | --- | --- | --- |
| `none` (*Do Not Save*) | Minimal security/billing metadata only | Default mode | Nothing to persist |
| `transcript` (*Transcript Only*) | Conversation text turns | Mode selection acknowledged | View, search, delete |
| `audio_transcript` (*Audio + Transcript*) | Text + private PCM/audio recording | Separate explicit recording consent (versioned) | Visible recording indicator, play via signed URL, delete audio & transcript |

> Microphone permission is **never** treated as consent to record and store audio.
