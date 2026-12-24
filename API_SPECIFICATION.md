# API Specification

Building an app or connecting an AI tool? Start with [docs/api-guide.md](docs/api-guide.md).

Status: proposed (Phase 1). From Phase 2, the OpenAPI document generated from the Zod schemas is the exact reference. This file covers conventions and scope.

## 1. Conventions

| Topic | Rule |
|---|---|
| Base path | `/api/v1` |
| Organization | In the path: `/organizations/{orgId}/...`. Never taken from the body or remembered in the session. |
| Authentication | Session cookie on the web. `Authorization: Bearer` with a session token on mobile, or with an API key. |
| Money | String of poisha, always BDT: `"amount": "10000000"` is 100,000.00 BDT |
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
| 403 | Not allowed, `KEY_NOT_ALLOWED` (an API key can't do this), or `MFA_REQUIRED` (enter the 2FA code), `MFA_SETUP_REQUIRED` (this organization requires 2FA), `STEP_UP_REQUIRED` (confirm it is you) |
| 404 | Not found, or belongs to another organization |
| 409 | State changed, duplicate, or rule conflict such as `PLAN_LIMIT_REACHED`, `PERIOD_CLOSED`, `HOLDINGS_FROZEN` or `VALUATION_CHANGED` |
| 422 | Valid input that breaks a business rule, such as `INSUFFICIENT_BALANCE`, `INSUFFICIENT_UNITS`, `VALUATION_TOO_OLD` or `EXCEEDS_DISTRIBUTABLE` |
| 429 | Too many requests |

## 2. Endpoints

### Global

| Path | Operations |
|---|---|
| `/auth/*` | providers, register, verify email, login, logout, password forgot, reset, change and confirm, Google start, link, confirm, unlink and callback. `google/start` and `google/confirm` take `returnTo`, a path on this site. `google/confirm` passes step-up for someone without 2FA. `providers` says whether Google and email are available. Without email, the password and email change addresses answer 404. |
| `/auth/mfa/*` | enroll, confirm, verify, recovery codes, disable, lost (ask for a reset), lost/stop |
| `/auth/email-change/*` | request, confirm, cancel |
| `/auth/mobile/*` | `authorize` (the website asks for a one-time code), `token` (the app exchanges it for a session). 404 until `MOBILE_REDIRECT_URIS` is set. |
| `/auth/connect/*` | `view` (what an AI app asks for), `decide` (connect it to one organization, or refuse) |
| `/auth/oauth2/*` | `authorize`, `token`, `register`, `revoke`, for AI apps. They follow OAuth 2.1, not the replies above. Found through `/.well-known/oauth-protected-resource/api/v1/mcp` and `/.well-known/oauth-authorization-server/api/v1/auth`. |
| `/mcp` | AI tools (Model Context Protocol, POST only). Takes an API key or an AI app's token, never a cookie. |
| `/users/me` | profile (not email, with `platformAdmin`), sessions, linked identities |
| `/invitations` | `view` and `accept`, with the token in the body |
| `/announcements` | what the platform tells this person now |
| `/organizations` | list mine, create |
| `/membership-applications` | my applications: apply by short name, answer, withdraw |
| `/notifications` | list (organizations, and `account` for security notices when the site has no email), mark all as read, `preferences` (which ones are also emailed) |
| `/health` | service status |

### Under `/organizations/{orgId}`

Every command that moves money or changes holdings only creates an approval request. Nothing happens until it is approved under `/approvals`.

| Path | Operations |
|---|---|
| `/` | read, update settings and policies |
| `/membership-applications` | list, request information. Approve or reject under `/approvals`. |
| `/memberships` | list, change status. Roles are under `/permissions`. |
| `/invitations` | list, create (the reply is the only time the link is shown), revoke |
| `/shareholders` | list, register, read, representatives, agreements. Approve under `/approvals`. Their statement is under `/reports`. |
| `/ownership` | share classes, `changes` (ask to issue, transfer or cancel), holdings on a date, history. Approve under `/approvals`. The screen works out dilution. |
| `/funds` | list funds and individual investments, create a fund, read one with its holders, `unit-changes` |
| `/investments` | list, create, `fund` (put money in), `income`, `sell`, `value` |
| `/expenses` | ask to record a cost of a fund or an investment |
| `/capital-calls`, `/commitments` | ask for commitments, list, cancel what is outstanding |
| `/contributions` | list, report money that arrived, `issue-units` for money that waited for a valuation |
| `/withdrawals`, `/capital-returns` | ask |
| `/payouts` | list what is owed and paid to shareholders, `pay` (report a payment) |
| `/accounting` | set up, accounts, entries (ask to post or reverse, list by account), trial balance, periods, close, ask to reopen. Approve under `/approvals`. `reconciliation`: read an account, import bank lines, match, undo. |
| `/distributions` | list with every line, `limits` (profit that can be shared now), ask |
| `/people` | member register: list, add, read, change, `import` (all or nothing) |
| `/fee-plans` | list, add, change |
| `/dues` | list (`status=unpaid` is oldest first), `charge`. `payments` and `{id}/waive` ask for approval. |
| `/club-money` | list, `summary` for a year. Recording income or spending and `{id}/reverse` ask for approval. |
| `/events` | list (30 days back by default, 200 at most), add (`weeks` repeats it), read, change, `cancel`, `reply`, `attendance`, `result` |
| `/teams` | list, add, read, change, `players` |
| `/committee` | list, add a post, `{id}/end` |
| `/announcements` | list, send |
| `/approvals` | list, decide, cancel, `policies`, `security` (the 2FA rule), `valuation-limit`, `delegations` |
| `/analytics/dashboard` | totals, 12 months, risks and an estimate |
| `/reports` | `statements`, `shareholders/{id}` (each movement says `paid`), `export/{name}` (CSV) |
| `/documents` | list, upload, versions, review, download link |
| `/permissions` | `me`, roles, and each member's roles and grants |
| `/api-keys` | list (own, or everyone's for whoever may suspend members), create (the reply is the only time the key is shown), `{id}/revoke` |
| `/connected-apps` | list AI apps, `{id}/revoke` |
| `/audit-logs` | list, newest first. Export is under `/reports/export/audit-log`. |

### Platform, under `/platform`

For platform administrators only. Any other signed-in person gets 404. Every change needs a fresh check, and a `reason` where it affects someone. No reply holds an organization's financial data, documents or identity details.

| Path | Operations |
|---|---|
| `/overview` | counts, sign-ups and active users for 30 days, storage, database size, messages, last daily check |
| `/organizations` | list (`search`, `status`, `plan`), read, `status` (suspend or activate), `plan` |
| `/plans` | list, create or replace by key |
| `/users` | list (`search`, `status`), read, `status` (deactivate or reactivate), `end-sessions` (also ends keys and connected apps, and says how many) |
| `/administrators` | list, add, remove |
| `/announcements` | list, add for everyone or one organization, end |
| `/audit-logs` | list (`action` prefix, `actorId`, `organizationId`, `result`, `from`, `to`) |
| `/account-recoveries` | list, approve, reject |

Not built: support access to an organization's data, feature flags.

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
