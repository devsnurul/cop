# ADR-0008: A site of plain files, and a free trial without email

Status: accepted, 2026-12-24

**Context:** The owner wants to run CoP for free. The Cloudflare free plan allows 10 ms of CPU per request and sends email only to addresses verified in the account. On staging a password sign-in used 173 to 325 ms, and building a page used 27 to 143 ms.

**Decision**
1. **Build the web app as plain files** (`output: "export"`). Cloudflare serves them free and without CPU time. The web Worker only forwards `/api/*` and points every organization's address at one built page. This replaces the OpenNext adapter.
2. **An empty `EMAIL_FROM` means the site cannot send email.** It then has no passwords and no email changes, because nobody could confirm or reset one. Google is the only way in, and security notices are kept in the app (`account_notices`).

**Alternatives**
- *Prepared pages behind the adapter:* still runs a page server for each request.
- *A separate "free mode" setting:* a second switch that could disagree with the first.
- *Weaker password hashing to fit 10 ms:* unsafe.

**Consequences**
- The content security policy uses a hash for each script in the built page, instead of a nonce for each request. `scripts/finish-build.mjs` adds it.
- API requests used 3 to 104 ms in the staging test, so some are over the free limit. Cloudflare stopped none, but it may. A money action commits as one batch, so a stopped request saves everything or nothing.
- To move to passwords and email: take the Workers Paid plan, add a domain and set `EMAIL_FROM`. No data moves.
