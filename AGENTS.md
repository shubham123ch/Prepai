# PrepAI — Permanent Engineering Rules (AGENTS.md)

These rules govern every phase of PrepAI development across Web, Mobile, Backend, AI, and Firebase.

## 1. Workflow & Discipline
- **Work phase by phase.** Never attempt to build all phases in a single pass. Do not start Phase N+1 until Phase N builds, passes tests, and its report is delivered.
- **Inspect before modifying.** Read existing files and conventions before editing. Preserve working code unless a change is required.
- **Verify external APIs.** Always check current official documentation for Gemini API, Gemini Live API, embeddings, and Firebase SDK versions before implementing provider integrations. Never hardcode outdated model IDs.
- **Honesty about status.** Never present mocked, stubbed, or placeholder data as live production functionality. Clearly label incomplete features and pending external configuration.
- **Ask before destructive actions.** Confirm before deleting data, altering IAM/security policies, changing core architecture, or deploying to cloud resources.

## 2. Architecture & Code Quality
- **Monorepo boundaries:**
  - `apps/web` — Next.js (App Router, React, TypeScript strict, Tailwind CSS)
  - `apps/mobile` — Expo React Native (TypeScript strict)
  - `apps/api` — Python 3.12 + FastAPI + Pydantic v2
  - `packages/shared-types` — Domain types shared across web and mobile
  - `packages/api-client` — Shared typed HTTP client (no separate business logic in web vs. mobile)
- **Service abstractions.** Keep Firebase, vector search, and Gemini behind clean interfaces/protocols so providers can be swapped without rewriting domain logic.
- **No direct database queries in UI components.** Web and mobile talk to the versioned backend API (`/api/v1/*`) or dedicated repository abstractions—never scatter Firestore queries inside React components.
- **Strict typing.** Enable TypeScript `strict: true` everywhere and Python type hints + Pydantic validation on all backend API inputs and outputs.

## 3. Database & Storage (Firebase / Cloud Firestore)
- **Primary database:** Cloud Firestore (NoSQL). Do not introduce PostgreSQL or Supabase as the primary application database.
- **Document design:** Every document carries `id`, `createdAt`, `updatedAt`, `createdBy`, `status`, and `version`. Use server timestamps for audit fields.
- **Avoid unbounded documents:** Never store entire chat histories, large audio payloads, or massive question arrays in a single document. Use subcollections (`messages`, `questions`, `responses`, `transcripts`, `recordings`) and paginate list queries.
- **Atomicity & efficiency:** Use transactions/batched writes where needed. Avoid duplicate reads/writes.
- **Vector search:** Hide retrieval behind a dedicated `VectorStore` interface. Evaluate Firestore Vector Search first before moving to Vertex AI Vector Search / Agent Retrieval if scale demands it.
- **Storage:** Private by default. Validate MIME types and sizes. Never expose permanent public URLs for private voice recordings.

## 4. Security, Privacy & Auth
- **Secrets stay server-side.** Never expose `GEMINI_API_KEY`, service account JSON, Admin private keys, or internal tokens in `NEXT_PUBLIC_*` or `EXPO_PUBLIC_*` variables.
- **Verify identity server-side.** Every protected FastAPI route must verify Firebase ID tokens via Firebase Admin SDK and enforce explicit ownership checks. Admin SDK bypasses Firestore Security Rules, so backend authorization is mandatory.
- **Deny-by-default rules.** Maintain strict `firestore.rules` and `storage.rules` and test them with the Firebase Emulator Suite.
- **AI tool safety.** The Gemini model never accesses Firestore directly or executes arbitrary queries. Every tool call is validated, authorized for the current user, and rate-limited by the backend.
- **Voice consent & retention:**
  - Support three modes: `none` (Do Not Save), `transcript` (Transcript Only), `audio_transcript` (Audio + Transcript).
  - Never treat microphone permission as consent to record or store audio.
  - Record explicit consent policy version and timestamp before storing audio.
  - Never silently upgrade or change a user's selected storage mode.
  - Default new voice sessions to `none` (`DEFAULT_CONVERSATION_SAVE_MODE=none`).

## 5. AI & Cost Controls
- Process large syllabuses and content generation in manageable async batches (never one giant prompt for an entire syllabus).
- Make content generation idempotent and versioned; check existing content before regenerating.
- Preserve source references (exam, syllabus, subject, chapter, topic, page numbers) on generated material.
- Track token usage, enforce rate limits, and keep concurrent voice session caps configurable.
- Mock external AI services in automated unit/integration tests; keep real-provider acceptance tests separate.
