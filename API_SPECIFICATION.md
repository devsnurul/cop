# API Specification

Status: proposed (Phase 1). From Phase 2, the OpenAPI document generated from the Zod schemas is the exact reference. This file covers conventions and scope.

## 1. Conventions

| Topic | Rule |
|---|---|
| Base path | `/api/v1` |
| Organization | In the path: `/organizations/{orgId}/...`. Never taken from the body or remembered in the session. |
| Authentication | Session cookie on the web, bearer token on mobile |
| Money | String of minor units plus currency: `{"amount": "10000000", "currency": "BDT"}` is 100,000.00 BDT |
| Units and shares | Strings, for the same reason: JSON numbers can lose precision |
| Dates | Instants are ISO 8601 UTC. Accounting dates are `YYYY-MM-DD`. |
| Pagination | `?limit=50&cursor=...`, maximum 100 |
| Filtering | Named parameters such as `?status=pending&from=2026-01-01` |
| Repeat safety | `Idempotency-Key` header, required on financial commands. The same key with different content returns `409`. |
| State changes | Named actions such as `POST .../approve`, not a status edit |

The paths suggested in the project brief are kept, but organization-owned ones are nested under the organization. The tenant is then visible in every URL, log line and permission check.

### Responses

```json
{ "data": { "id": "..." }, "meta": { "requestId": "..." } }
```

```json
{ "data": [], "meta": { "requestId": "...", "nextCursor": null } }
```

```json
{
  "error": {
    "code": "SELF_APPROVAL_NOT_ALLOWED",
    "message": "You created this request, so someone else must approve it.",
    "fields": {}
  },
  "meta": { "requestId": "..." }
}
```

| Status | Meaning |
|---|---|
| 400 | Invalid input |
| 401 | Not signed in |
| 403 | Not allowed, or `MFA_REQUIRED` / `STEP_UP_REQUIRED` |
| 404 | Not found, or belongs to another organization |
| 409 | State changed, duplicate, or rule conflict such as `PERIOD_CLOSED`, `HOLDINGS_FROZEN` or `VALUATION_CHANGED` |
| 422 | Valid input that breaks a business rule, such as `INSUFFICIENT_BALANCE`, `INSUFFICIENT_UNITS`, `VALUATION_TOO_OLD` or `EXCEEDS_DISTRIBUTABLE` |
| 429 | Too many requests |

## 2. Endpoints

### Global

| Path | Operations |
|---|---|
| `/auth/*` | providers, register, verify email, login, logout, password forgot, reset, change and confirm, Google start, link, unlink and callback |
| `/auth/mfa/*` | enroll, confirm, verify, recovery codes, disable, lost (ask for a reset), lost/stop |
| `/auth/email-change/*` | request, confirm, cancel |
| `/users/me` | profile (not email), sessions, linked identities, notification preferences |
| `/organizations` | list mine, create |
| `/membership-applications` | my applications: apply by short name, answer, withdraw |
| `/notifications` | list, mark read |
| `/webhooks/payments/{connectionId}` | provider callbacks. The connection identifies the organization and its signing key. |
| `/health` | service status |

### Under `/organizations/{orgId}`

| Path | Operations |
|---|---|
| `/` | read, update settings and policies |
| `/membership-applications` | list, request information. Approve or reject under `/approvals`. |
| `/memberships` | list, change status. Roles are under `/permissions`. |
| `/shareholders` | list, register, read, representatives, agreements. Approve under `/approvals`. Statement in Phase 6. |
| `/ownership` | share classes, `changes` (ask to issue, transfer or cancel), holdings on a date, history. Approve under `/approvals`. The screen works out dilution. |
| `/funds` | pooled funds: create, holdings, performance |
| `/investments` | create, allocate, value, record income and expense, exit, participants |
| `/capital-calls`, `/commitments` | create, list, cancel |
| `/contributions` | submit, verify, reject |
| `/withdrawals` | request, cancel, pay |
| `/payment-connections` | add, replace credentials, disable |
| `/transactions` | payments: initiate, upload evidence, verify, refund |
| `/accounting` | set up, accounts, entries (ask to post or reverse, list by account), trial balance, periods, close, ask to reopen. Approve under `/approvals`. Reconciliation is planned (5e). |
| `/distributions` | calculate, submit, schedule, pay, statements |
| `/approvals` | list, decide, cancel, `policies`, `security` (the 2FA rule), `delegations` |
| `/analytics` | organization, investment, shareholder |
| `/reports` | request, status, download |
| `/documents` | list, upload, versions, review, download link |
| `/permissions` | `me`, roles, and each member's roles and grants |
| `/audit-logs` | search, export |

### Platform, under `/platform`

Account recoveries (built): list, approve, reject. Planned: organizations, users, access grants, settings, feature flags, health, usage, audit. Uses separate permissions from organization roles.

## 3. Example: a distribution

```
POST /api/v1/organizations/{orgId}/distributions
Idempotency-Key: 0190f1c2-...

{ "target": { "type": "pool", "id": "..." },
  "periodStart": "2026-01-01", "periodEnd": "2026-12-31",
  "recordDate": "2026-12-31",
  "declared": { "amount": "10000000", "currency": "BDT" } }
```

The client sends the amount to declare. The server calculates the distributable limit and every line, and returns them as a draft. `POST .../submit` recalculates the lines, freezes holdings and starts approval. The limit is checked again at final approval. Nothing is posted or paid until approval is complete.
