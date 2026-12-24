# Architecture

Status: approved and built, except online payments (section on payment providers), which are planned for after v1.0.0. Individual decisions are in [ADR/](ADR/).

## 1. Overview

```
Browser, and the phone app (apps/mobile)
        │  https://app.example.com
        ▼
  Web Worker                 plain files built with Next.js, screens only
        │  /api/* over a private service binding
        ▼
  API Worker                 Hono + TypeScript, all business rules
        ├──► D1              records, ledger, audit
        ├──► R2              private documents
        ├──► Queues          email and notifications
        ├──► KV              not used yet
        └◄── Cron            deadlines, outbox, checks, backups
```

There are two Workers on one hostname. The website is plain files, so most pages need no code to run. The web Worker passes `/api/*` to the API Worker over a service binding, a private link inside Cloudflare, and serves one built page for every organization. See [ADR-0008](ADR/0008-static-site-and-free-trial.md). The API has no public address of its own, and no domain is needed to start. The web app has no database access and no business rules. It calls the same API as the phone app. Sharing a hostname means session cookies are first-party and browsers need no cross-origin setup.

## 2. Repository layout

```
apps/
  web/                 Next.js screens and components
  api/
    src/modules/       one folder per business area
    src/platform/      D1, R2, queues, logging, errors
    migrations/        Drizzle migrations plus hand-written triggers
packages/
  contracts/           Zod schemas and types shared by API and web
  money/               integer money, allocation, rates
```

npm workspaces, with no extra monorepo tool.

## 3. Modules

The API is a modular monolith: one deployment with clear internal boundaries.

| Group | Modules |
|---|---|
| Access | authentication, authorization, organizations, membership, platform-admin |
| Ownership | shareholders, ownership, pools (funds and direct), investments |
| Money | accounting, capital, payments, distributions |
| Shared | approvals, documents, notifications, audit |
| Read only | reporting, analytics |

Each module has the same four parts:

| Part | Job |
|---|---|
| `routes.ts` | HTTP only: validate input, call the service, shape output |
| `service.ts` | Business rules and authorization |
| `repository.ts` | The only place with SQL |
| `*.test.ts` | Tests |

Rules:

- A module uses another module's service, never its repository or tables.
- Only `accounting` creates journal entries. Other modules ask it for the statements to include in their batch.
- Reporting and analytics read, and never write.
- Every repository method takes a tenant context. There is no way to query tenant data without one.

## 4. How a financial command works

Example: approving a contribution.

1. Validate the request and `Idempotency-Key`.
2. Load the session, membership and permissions from D1.
3. Check permission, amount limit, separation of duties and a recent check that it is really this person.
4. Load the records and calculate in TypeScript.
5. Build one atomic batch: guards, status change, units issued, journal entry, audit event, outbox message.
6. Submit it. Everything commits or nothing does.
7. A queue consumer sends the notification.

D1 cannot hold a transaction open while code runs, so the guards in step 5 re-check the facts from step 4. See [DATABASE_DESIGN.md](DATABASE_DESIGN.md#4-transactions-and-concurrency).

**Outbox:** messages are saved in the same batch as the change, then sent to the queue. A failed queue call therefore cannot lose a notification, and a rolled-back change cannot send one. Queues can deliver a message twice, so consumers ignore repeats by message ID.

## 5. Approvals

Approvals are one shared engine. Contributions, withdrawals, distributions and ownership changes do not write their own.

- A policy is chosen by operation and conditions such as amount, then **copied into the request**. Later policy edits do not affect requests in progress.
- The request stores the exact content, and a trigger stops it from changing.
- One person counts once per request, across all steps and including delegation.
- Changing a policy is itself an approved request, under the current policy.
- When the final step is approved, the business action runs in the same batch.
- Cron marks overdue steps and notifies approvers. It never approves anything.

## 6. Online payments (planned, not in v1.0.0)

Each organization has its own payment connection. A provider adapter is created with the decrypted credentials of one connection, so it cannot act for another organization.

```ts
interface PaymentProvider {
  initiate(input: InitiateInput): Promise<InitiateResult>;
  verifyWebhook(request: Request): Promise<ProviderEvent>;
  fetchStatus(providerPaymentId: string): Promise<ProviderStatus>;
  refund(input: RefundInput): Promise<ProviderRefund>;
}
```

A payment succeeds only after a verified webhook, or a server-side status check, that matches the expected amount and currency. A browser redirect only shows a "checking" page. A scheduled job looks for payments that never received a webhook.

## 7. Choice of Cloudflare services

| Service | Used for | Not used for |
|---|---|---|
| D1 | All records, sessions, permissions, lockouts | Files |
| R2 | Documents, exports, backups | Anything public |
| KV | Public configuration and provider metadata | Sessions, permissions, balances. Changes can take 60 seconds or more to spread. |
| Queues | Email and notifications | Anything that must finish before replying |
| Cron | Deadlines, outbox retry, integrity check, backup | |
| Rate limiting | First line against floods | Exact limits. Counts are approximate and per location, so lockouts are in D1. |

## 8. Technology versions

Checked on 2026-12-23. Exact versions will be locked in Phase 2.

| Package | Version | Note |
|---|---|---|
| Node.js | 22.19 or later | Required by Wrangler and Hono |
| Next.js | 16.5.3 | Used to build plain files. No page server runs. |
| Hono | 5.0.5 | |
| Drizzle ORM | 0.45.4 | |
| Better Auth | 1.7.31 | See [ADR-0004](ADR/0004-authentication.md) |
| TypeScript | 6.0.x | **Not 7.** The lint tools accept versions below 6.1. |
| Vitest | 4.1.x | With `@cloudflare/vitest-plugin`, the new name of the Workers test pool |

## 9. Main risks

| Risk | Response |
|---|---|
| A query without a tenant filter leaks data | Mandatory tenant context, composite foreign keys, an isolation test for every endpoint |
| D1 handles writes for all organizations in one database | Short batches, reports outside peak paths, load test in Phase 7, PostgreSQL as the exit |
| 10 GB database limit | Alert at 5 GB |
| A restore affects every organization | Correct mistakes with reversals. Restore only for disasters. |
| The free plan may stop requests that need too much CPU time | Use it for a trial only, and Workers Paid before real money. See [DEPLOYMENT.md](DEPLOYMENT.md#5-costs). |
| Legal status of pooled money | Legal advice before launch (SRS Q5) |
| Scope is very large | Strict phases. Each must meet its criteria before the next. |
