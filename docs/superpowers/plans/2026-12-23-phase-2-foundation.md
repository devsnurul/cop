# Phase 2 Foundation Implementation Plan

**Goal:** A fresh clone runs locally, and one request travels from the web app through the API to D1.

**Architecture:** Two Workers. `apps/api` (Hono) holds all logic and data access. `apps/web` (Next.js on OpenNext) only shows screens. `packages/contracts` holds the Zod schemas both use.

**Spec:** [ARCHITECTURE.md](../../../ARCHITECTURE.md), [API_SPECIFICATION.md](../../../API_SPECIFICATION.md), [DEPLOYMENT.md](../../../DEPLOYMENT.md)

**Execution:** in one session, by the author of the plan.

## Global constraints

- Node 22.19 or later, TypeScript 6.0 (lint tools reject 6.1 and later), Vitest 4.1
- Strict TypeScript, no `any`
- Responses use `{data, meta}` or `{error, meta}`, with `meta.requestId`
- SQL only in repositories
- No secrets, and no sample financial data
- Nothing is built before a phase needs it: no KV, no money package, no auth

## Tasks

- [x] **1. Workspace:** npm workspaces, strict TypeScript, ESLint, `.node-version`, `.gitignore`
- [x] **2. Contracts:** `apiError`, `meta`, `healthResponse`
- [x] **3. API shell:** `createApp()`, request IDs, JSON logs, error handling, secure headers, `GET /api/v1/health`, `GET /api/v1/openapi.json`
- [x] **4. Data and outbox:** Drizzle schema and first migration (`outbox`), R2 binding, `outboxInsert(db, topic, payload)`, `dispatchOutbox(env)` on cron, `consumeOutbox(batch, env, handlers)` on the queue
- [x] **5. Web shell:** Tailwind, shadcn/ui components, status page that reads the health endpoint
- [x] **6. CI and documents:** types, lint, tests, build, migration check, database rule test; setup commands in the README

## Review focus

Each has a test in the task that owns it.

- An unexpected error must not leak its message or stack to the client
- A caller-supplied request ID that is too long or has odd characters must be replaced
- The database being down must give 503 from health, not 200
- The same queue message delivered twice must run its handler once
- A failed queue send must leave the outbox message to be sent later
