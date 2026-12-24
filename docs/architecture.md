# PrepAI — System Architecture & Workspace Analysis

## 1. Existing Workspace Analysis
- Host workspace `/home/antigravity` started clean (no existing app repository).
- PrepAI monorepo created at `/home/antigravity/prepai`.
- Verified local toolchain:
  - Node.js `v22.23.5`, npm `12.2.2`, pnpm `12.21.0`
  - Python `3.12.16`
  - Git `2.56.1`
- Google Cloud plugin is connected in the environment, and Phase 1 is intentionally run **locally first** (no cloud provisioning or deployment yet).

## 2. Proposed Monorepo Folder Structure
```text
prepai/
├── AGENTS.md
├── package.json
├── pnpm-workspace.yaml
├── firebase.json
├── firestore.rules
├── firestore.indexes.json
├── storage.rules
├── .env.example
├── .gitignore
├── docs/
│   ├── architecture.md
│   ├── firebase-schema.md
│   ├── gemini-live-architecture.md
│   ├── api-spec.md
│   └── roadmap.md
├── packages/
│   ├── shared-types/          # Strict TypeScript domain & API DTO types
│   └── api-client/            # Shared typed HTTP client for Web & Mobile
└── apps/
    ├── web/                   # Next.js (App Router) + React + TS + Tailwind
    ├── mobile/                # Expo React Native + TypeScript
    └── api/                   # Python FastAPI backend + pytest suite
```

## 3. High-Level System Architecture

```mermaid
flowchart LR
    Web["Next.js Web App<br/>(apps/web)"] --> Client["Shared API Client<br/>(@prepai/api-client)"]
    Mobile["Expo Mobile App<br/>(apps/mobile)"] --> Client
    Client -->|"HTTPS + Firebase ID Token"| API["FastAPI Backend<br/>(apps/api on Cloud Run)"]

    API --> Auth["Firebase Auth<br/>(Admin Token Verification)"]
    API --> DB["Cloud Firestore<br/>(Primary NoSQL DB)"]
    API --> Storage["Firebase / Cloud Storage<br/>(Private Docs & Consented Audio)"]
    API --> Tasks["Cloud Tasks<br/>(Async Syllabus & Content Jobs)"]
    API --> Vector["VectorStore Interface<br/>(Firestore KNN -> Vertex AI)"]
    API --> Gemini["Gemini Provider Interface<br/>(Content Gen / RAG / Embeddings)"]

    Web -.->|"Short-lived Ephemeral Token"| Live["Gemini Live API<br/>(WebSocket Real-Time Audio)"]
    Mobile -.->|"Short-lived Ephemeral Token"| Live
    API -->|"Mint Token & Validate Tools"| Live
```

## 4. Key Architectural Decisions

### Primary Database: Cloud Firestore
- NoSQL document model chosen per specification (no PostgreSQL/Supabase as primary DB).
- Flat/normalized entities paired with subcollections for unbounded streams (`messages`, `transcripts`, `responses`, `questions`).

### Vector Search Strategy
- Evaluated **Firestore Vector Search** vs. **Vertex AI Vector Search (Agent Retrieval)**:
  - **Initial choice (Phase 4): Firestore Vector Search** (`find_nearest` exact KNN with pre-filtering on `examId`, `syllabusId`, `topicId`). Avoids separate vector infrastructure, keeps embeddings co-located with syllabus metadata, and minimizes initial operational overhead.
  - **Future escape hatch:** All retrieval goes through a `VectorStore` abstract interface in `apps/api/app/ai/retrieval/`, allowing drop-in migration to Vertex AI Vector Search / Agent Retrieval if corpus size or ANN latency demands it.

### Modular AI & RAG Pipeline
```text
Syllabus Upload (PDF/DOCX/PPTX/TXT/Image)
  -> Validate MIME & size -> Store original in Firebase Storage
  -> Extract text (+ OCR for scans)
  -> Structure subjects / units / chapters / topics (preserving page refs)
  -> Admin/User validation -> Persist in Firestore
  -> Semantic chunking (configurable size & overlap)
  -> Embedding generation -> VectorStore persistence
  -> Grounded RAG retrieval -> Study materials / Questions / AI Tutor
  -> Quality validation -> Versioned Firestore persistence
```

### Shared Web & Mobile Business Layer
- Both `apps/web` and `apps/mobile` consume `@prepai/shared-types` and `@prepai/api-client`.
- Zero duplicated business logic, DTOs, or request serialization across web and mobile.

## 5. Security Model Summary
1. **Authentication:** Firebase Authentication (Email/Password, Google Sign-In, Password Reset, Email Verification). Backend verifies ID tokens on every protected route via Firebase Admin SDK.
2. **Authorization:** Explicit owner checks in FastAPI services + deny-by-default `firestore.rules` and `storage.rules`.
3. **Secrets:** `GEMINI_API_KEY`, service accounts, and backend credentials live solely on `apps/api` (Cloud Secret Manager in production, `.env` locally).
4. **AI Tool Guardrails:** Gemini Live and text tutor call backend-validated tools scoped strictly to the authenticated user's UID—never direct DB access.
5. **Privacy by Default:** Voice session storage defaults to `none` (Do Not Save); explicit, separate versioned consent is required before persisting audio.
