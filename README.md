# PrepAI

Multilingual AI-powered competitive examination preparation platform (Web + Android + iOS + FastAPI + Firebase/Firestore + Gemini).

> **Current Stage:** Phase 1 — Architecture & Monorepo Foundation (running locally).

## Structure
- `apps/web` — Next.js (App Router, React, TypeScript strict, Tailwind CSS v4)
- `apps/mobile` — Expo React Native (TypeScript strict)
- `apps/api` — Python FastAPI backend + Pydantic v2 + pytest
- `packages/shared-types` — Shared TypeScript domain types
- `packages/api-client` — Shared typed HTTP client
- `docs/` — Architecture, Firestore schema, Gemini Live design, API spec, roadmap
- `AGENTS.md` — Permanent engineering rules

## Local Quick Start

### 1. FastAPI Backend (`http://localhost:8000`)
```bash
cd apps/api
python3 -m venv .venv
source .venv/bin/activate
pip install -e ".[dev]"
pytest
uvicorn app.main:app --reload --port 8000
```

### 2. Shared Packages + Next.js Web (`http://localhost:3000`)
```bash
pnpm install
pnpm build:types && pnpm build:client
pnpm dev:web
```

### 3. Typecheck All JS/TS Workspaces
```bash
pnpm typecheck
```
