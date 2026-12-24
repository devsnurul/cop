# API guide

For building the mobile app, writing a script or connecting an AI tool. The exact reference for every operation is the OpenAPI document at `/api/v1/openapi.json`. Import it into Postman, or generate a client from it.

Examples use `https://jointventure.space`. Use your own site's address.

## The basics

- **Money** is a whole number of poisha, as text. `"150050"` is 1,500.50 taka. **Units** are millionths, as text. `"12500000"` is 12.5 units. Use a big-integer type, never floating point.
- **Answers** are `{ "data": ..., "meta": { "requestId": "..." } }`. Errors are `{ "error": { "code", "message", "fields" }, "meta" }`. Decide on `code`. Show `message` to people.
- **Commands that move money or holdings** need an `Idempotency-Key` header: a new random UUID for each new command. If the answer is lost, send the same command with the same key, and it will not happen twice.
- They only make a request. Nothing is recorded until another person approves it.

| Status | What to do |
|---|---|
| 401 | Sign in again, or replace the key |
| 403 `STEP_UP_REQUIRED` | Confirm who the person is, then repeat. See below. |
| 403 `KEY_NOT_ALLOWED` | An API key can never do this. A person must. |
| 409 | Something changed. Load it again. |
| 429 | Wait a minute |

## Scripts: API keys

Create a key in the organization's settings. It works in that organization only, sees what you may see, and is shown once.

```bash
export JV_KEY="paste-your-key-here"
curl https://jointventure.space/api/v1/organizations -H "Authorization: Bearer $JV_KEY"
```

```bash
curl "https://jointventure.space/api/v1/organizations/ORGANIZATION_ID/contributions" \
  -H "Authorization: Bearer $JV_KEY" -H "Content-Type: application/json" -H "Idempotency-Key: $(uuidgen)" \
  -d '{"poolId":"FUND_ID","shareholderId":"SHAREHOLDER_ID","amount":"5000000","receivedOn":"2026-12-01","method":"bank_transfer","reference":"TRX-1"}'
```

The second one needs a key with the `draft` scope. In the OpenAPI document, `x-api-key-scope` marks every operation a key may use. A key may make 60 requests a minute. Never put a key in an app that you give to other people, or in Git.

## The mobile app

Do not use an API key. The person signs in through the phone's own browser (ASWebAuthenticationSession on iOS, Custom Tabs on Android), never inside a web view, because Google refuses those.

1. Make a random `codeVerifier` (43 to 128 letters, digits, `-`, `.`, `_` or `~`) and a random `state`. The `codeChallenge` is the SHA-256 of the verifier, as base64url without `=`.
2. Open `https://jointventure.space/app-sign-in` with `redirectUri`, `codeChallenge` and `state` in the query. The person signs in with Google, and with 2FA if they use it.
3. The browser returns to `redirectUri?code=...&state=...`. Stop if `state` is not yours.
4. Exchange the code within two minutes. It works once, and a mistake uses it up.

```bash
curl https://jointventure.space/api/v1/auth/mobile/token -H "Content-Type: application/json" \
  -d '{"code":"CODE","codeVerifier":"VERIFIER","redirectUri":"space.jointventure.app://signed-in"}'
# {"data":{"token":"...","expiresAt":"..."},"meta":{...}}
```

Send `Authorization: Bearer <token>` with every request, and keep the token in the Keychain or Keystore. It is a normal session: 7 days, renewed by use, listed under Security, and ended by `POST /api/v1/auth/logout`.

**`STEP_UP_REQUIRED`:** someone with 2FA enters a code, sent to `POST /api/v1/auth/mfa/verify` as `{"code":"123456"}`. Someone without 2FA goes through the browser sign-in again, with `recent=1` added to the address. Use the new token and end the old session.

**For another app,** add its exact address to `MOBILE_REDIRECT_URIS` in `apps/api/wrangler.jsonc` (several are separated by spaces) and deploy. Prefer an `https` address that the app has claimed (universal link or app link), because another app can claim the same custom scheme.

## AI tools

The address is `https://jointventure.space/api/v1/mcp`.

**Claude Code,** with an API key:

```bash
claude mcp add --transport http joint-venture https://jointventure.space/api/v1/mcp --header "Authorization: Bearer $JV_KEY"
```

**Claude.ai and ChatGPT:** add a custom connector with the address. The site then asks you to sign in, and to choose the organization and what the app may do. No key is needed.

| Tools | |
|---|---|
| Read | `list_organizations`, `get_organization_summary`, `list_funds`, `get_fund`, `list_investments`, `list_shareholders`, `list_pending_approvals`, `get_trial_balance`, `get_financial_statements`, `list_recent_activity` |
| Draft, only if you allowed it | `draft_contribution`, `draft_expense` |

Tools give and take money in taka as text, such as `"1500.50"`, not poisha. No tool can approve, pay, or show identity numbers.

What the AI reads is sent to the company that runs it. Names and notes were typed by users, and someone could write text there to mislead an AI. So give it `read` unless you need drafts, and check a draft before you approve it.

Stop a key or disconnect an app in the organization's settings. It stops at once.
