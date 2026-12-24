# PrepAI — 10-Phase Roadmap & External Setup Checklist

## Implementation Roadmap
| Phase | Scope | Status |
| --- | --- | --- |
| **Phase 1** | Architecture, `AGENTS.md`, monorepo, shared types/API client, Next.js shell, Expo scaffold, FastAPI foundation, env templates, local tests | **Done** |
| **Phase 2** | Firebase Auth, Firestore repos, Storage, Admin SDK middleware, strict Security Rules + Emulator tests | **Done (Local Emulator)** |
| **Phase 3** | Exam management, syllabus upload (PDF/DOCX/PPTX/TXT/Image), OCR, structured extraction & versioning | **Done (Local Emulator)** |
| **Phase 4** | Gemini API provider abstraction, embeddings, `VectorStore` (Firestore KNN), RAG pipeline, study notes/flashcards | **Done (Key Pending)** |
| **Phase 5** | Question generation & validation, quiz engine, full-length mock tests, timer, scoring, negative marking | **Done (Key Pending for Live Gen)** |
| **Phase 6** | Text-based AI Tutor with RAG grounding, syllabus citations, Hindi/English/Hinglish | **Done (Key Pending for Live Gen)** |
| **Phase 7** | Gemini Live Voice Tutor (ephemeral tokens, 16/24 kHz PCM, captions, interruptions, consent & retention) | **Done (Key Pending for Live Audio)** |
| **Phase 8** | Full responsive web polish + Expo mobile integration & native audio dev build testing | **Done (EAS Dev Build Ready)** |
| **Phase 9** | Progress analytics, weak-topic detection, AI study planner, spaced repetition | **Done (Local Emulator)** |
| **Phase 10** | Security/Rules audit, prompt-injection hardening, load/cost testing, Cloud Run deployment | **Done (Local Ready · Cloud Deploy Pending User)** |

## External Accounts & Configuration Checklist (Needed Starting Phase 2+)
- [ ] **Google Cloud / Firebase Project** (separate `dev`, `staging`, `prod` projects; Starter Tier or standard billed project)
- [ ] **Firebase Authentication** enabled (Email/Password + Google Sign-In + authorized domains)
- [ ] **Cloud Firestore** database created (Native/Enterprise mode) + vector/composite indexes
- [ ] **Firebase Storage** bucket configured with private default rules
- [ ] **Gemini API Key** (`GEMINI_API_KEY`) stored in backend `.env` locally and Secret Manager in production
- [ ] **Verified Live Model ID** (`GEMINI_LIVE_MODEL=gemini-3.8-live` or `gemini-4-live` with `GEMINI_API_VERSION=v1beta`)
- [ ] **Google Cloud Run** & **Cloud Tasks** (for async document/AI generation jobs in staging/prod)
- [ ] **Expo / EAS Account** (for Android/iOS development builds testing native audio in Phase 7/8)
