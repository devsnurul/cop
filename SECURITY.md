# Security Design

Status: implemented, except online payments (their webhooks, credentials and `PAYMENT_CREDENTIAL_KEYS`) and platform support access to an organization's data. Neither exists yet. No independent security test has been done.

## 1. Authentication

| Area | Design |
|---|---|
| Library | Better Auth for passwords, sessions, email verification and OAuth. 2FA is a small module of our own on a vetted TOTP library. See [ADR-0004](ADR/0004-authentication.md). |
| Password hashing | scrypt from the runtime's native `node:crypto`, N=16384, r=8, p=5. Workers does not support native Argon2. |
| Sessions | Random token in a `__Host-` cookie: `HttpOnly`, `Secure`, `SameSite=Lax`. Only its hash is stored. Checked in D1 on each request, so revocation is immediate. |
| Mobile | The same sessions through a bearer token. See "Mobile, keys and AI tools" below. |
| Password lockout | Counted per email in D1, before the password is checked. After five wrong attempts sign-in locks for 1 minute, doubling up to 1 hour. It starts short because anyone who knows an email can cause it. Responses never reveal whether an account exists. |
| Password reset | Single-use token, hashed, valid 30 minutes. Revokes all other sessions. Does not bypass 2FA. |
| Email change | Needs a fresh check (see step-up below) and a link sent to the new address. The change happens 72 hours after the request. Until then the old address stays in use, including for password reset, and it can cancel. Cancelling signs out every device. |
| Links in emails | The token comes after `#`, so it never reaches a server log |

### A site without email

With no `EMAIL_FROM`, passwords and email changes are off and Google is the only way in. Every notice that would be emailed is shown under Notifications instead. Someone who can't sign in doesn't see them, so a 2FA reset relies more on the other owners, who see the notice and can stop it. For someone without 2FA, their Google account is the only protection: whoever takes it over can do everything they can. 2FA is optional, so owners, finance roles and platform administrators should be told to turn it on.

### OAuth and OIDC

- Authorization Code flow with PKCE, `state` and `nonce`, and an exact list of redirect addresses.
- Accounts are identified by provider and provider subject, never by email.
- If the email already belongs to an account, sign-in stops and asks the user to sign in to that account first, then link.
- The last remaining sign-in method cannot be unlinked.

### Mobile, keys and AI tools

See [ADR-0011](ADR/0011-api-keys-mobile-and-ai-access.md).

**Origin and cookies.** A cookie request that changes something needs the site's own Origin. A request with `Authorization: Bearer` first loses its cookies, and only then may skip that check. A wrong token gets 401 and never falls back to a cookie. Four addresses called by apps have no cookies and no Origin either, because they come before there is a token: `/auth/mobile/token` and `/auth/oauth2/token`, `register` and `revoke`. What allows a request there is in the request itself.

**API keys.** 256 random bits, shown once, stored as a SHA-256 hash, at most one year. Creating one needs a recent check. Each use checks again:

- the key is not stopped or expired, and its owner is active and still a member
- the organization is active, and the owner has 2FA if it requires that
- the route is on the list in `credentials.ts`. Everything else refuses keys: approving, paying, distributing, roles, members, policies, documents, exports, keys and `/platform`.
- the owner's permissions now, reduced to reading and, for `draft`, three kinds of request. Identity numbers are always hidden, and so is what an applicant wrote in a membership request.

**After a break-in.** A password reset, a cancelled email change, a 2FA reset, a deactivation and an administrator's "sign out everywhere" also end every key and connected app of that person, in every organization. An ordinary password change keeps them, and its notice says so. The person gets a notice when a key is created or an app is connected. It leaves out the name of the key or app, because a name can contain a link.

A key may make 60 requests a minute. Unknown keys count against the caller's address, apart from sign-in. Whoever may suspend members can see and stop every key of the organization. Ending a membership stops its keys for good. Creating, stopping and refused use are logged, refused use at most once a minute for each key. A request drafted with a key records which key.

**Mobile sign-in.** The code has 256 random bits, works once, lasts two minutes, ends when the browser signs out, and needs the PKCE secret (S256). Addresses must match `MOBILE_REDIRECT_URIS` exactly. The website's page needs a press of a button, so no app can take a session silently ([ADR-0016](ADR/0016-mobile-app.md)). The app's session keeps the browser's real 2FA and check times, so it is never more trusted than the browser was.

**AI apps (OAuth 2.1).** The person must choose the organization and scope on our own page every time, after a recent check, and an app can't ask for that page to be skipped. Tokens work only at `/api/v1/mcp`, are stored as hashes and last one hour. A refresh token lasts 30 days and is replaced at each use; using an old one again ends the connection. A connection must be confirmed again after a year. The name an app shows is its own claim, so the page also shows where the person will be sent. The scheme is shown too when it is not a website. Errors before the decision are shown on our own page, never sent to the app's address, because anyone can register an address. Addresses that an app supplies for keys, logos or logout are dropped, because the server must not fetch them.

**Registering an app is open to anyone, so it is limited:** 20 an hour for each address and 40 for each IPv6 /48 network, 8 KB, and 100 apps that nobody has connected yet, which a database trigger enforces. They are deleted after an hour. Someone with five IPv4 addresses or three IPv6 /48 networks can keep those places full. Then new apps can't be added until up to an hour after they stop. Apps already connected keep working.

**Addresses.** Limits count an IPv6 /64 network as one address, because one home or phone can use all of it.

**AI tools and untrusted text.** Text typed by users can try to give an AI orders. Tools say that it is data. The real protection is that no tool can approve or pay, and that another person checks each draft.

### Two-factor authentication

- 2FA state belongs to the **session** (`mfa_verified_at`), so password and OAuth users follow the same rules.
- Until 2FA is complete, a session can reach only the 2FA and sign-out endpoints.
- TOTP secrets are encrypted with AES-GCM using a versioned key from Worker secrets.
- **Replay:** the last accepted time step is stored. A code is accepted only if its step is newer, in one conditional update, so a code works once even under simultaneous requests.
- **Recovery codes:** ten codes of at least 128 bits, shown once, stored as hashes, used once.
- **Guessing:** wrong TOTP and recovery codes are counted together, per user, in D1. Five failures lock 2FA for 15 minutes, doubling each time, and the user is emailed. A new session does not reset the count.
- Disabling 2FA or regenerating codes requires fresh verification and sends an email.
- 2FA is optional for every role, including owners and platform administrators ([ADR-0009](ADR/0009-optional-2fa.md)). An organization can require it from all its members. That is off until the organization approves it.
- Someone who has turned on 2FA must always use it, at sign-in and for step-up.
- **Step-up:** sensitive actions need a fresh check from the last 5 minutes. These include approving money movement, changing roles, changing approval or security policies, opening identity documents, making invitation links, and every change by a platform administrator.

| The person has | What passes step-up |
|---|---|
| 2FA | A 2FA code or recovery code only |
| A password, no 2FA | The password, or Google if it is linked |
| Google only | Choosing their Google account again |

**Step-up with Google.** `POST /auth/google/confirm` starts a normal Google sign-in with new PKCE, `state` and `nonce` values. It counts only if the Google subject is already linked to the signed-in person, the same session is still live, and that person has no 2FA. The last two are checked again when Google answers. Another Google account is refused and never linked. The person returns to a path on this site; anything else is refused.

**What it does not prove.** Google says it "does not support Google Account reauth requests". `prompt` accepts only `none`, `consent` and `select_account`, and `max_age` is not documented. We send `select_account`, so the person must choose their account, but Google may not ask for a password. Someone at an unlocked computer where the person is signed in to Google can pass. It does stop a stolen session cookie used on another computer. Only 2FA closes this gap. Google can return the time of the last sign-in (`auth_time`) for published and verified apps that turn it on; we could refuse old ones later, but the person would have no direct way to renew it.

### Lost phone and lost recovery codes

Password reset does not help here, on purpose. Recovery is manual:

1. The user asks support, which checks their identity against documents already on file.
2. Two platform administrators approve. Neither can be the user.
3. The user, and the other owners of their organizations, are emailed. A 72-hour wait starts, and any of them can stop it.
4. 2FA is reset and all sessions end. The user can sign in without 2FA and is asked to set it up again only where an organization requires it.

Every step is audited. Organizations are advised to have at least two owners.

## 2. Authorization

Permissions are named `resource.action`, such as `distribution.approve`. Everything is denied unless allowed. Each check runs in this order:

1. Is the session valid, with 2FA if the person has it or the organization requires it?
2. Is the membership in **this** organization active, and is the organization active?
3. Does any explicit deny match? If so, refuse.
4. Does any role or grant allow it, within its scope (organization, pool, investment or single resource) and before it expires?
5. Do the conditions hold: amount limit, status, department, own records only, time?
6. Separation of duties:
   - The creator of a request can never approve it.
   - Nobody can approve an action on **their own individual record**, such as their withdrawal, contribution or units.
   - Actions that affect all holders by the same rule, such as a distribution, do not count as individual. Shareholders may approve those, unless they created them. A manual distribution does count, for anyone who receives money from it.
7. Remove fields this person may not see.

Checks run in API services. The web app hides buttons only for convenience.

Denied access to another organization's record returns `404`, not `403`, so it does not confirm the record exists.

### Default roles

| Role | Can | Cannot |
|---|---|---|
| Owner | Everything in the organization | Approve their own requests, change their own holdings |
| Administrator | Members, roles, settings | Approve money movement by default |
| Finance manager | Approve money movement, close periods | Approve what they created |
| Accountant | Post entries, verify payments, reconcile | Approve distributions |
| Investment manager | Manage assigned investments | Post journal entries |
| Compliance officer | Applications, identity documents, agreements | Move money |
| Auditor | Read everything, including audit logs | Change anything |
| Shareholder | Own records | Other shareholders' records |
| Read-only | Summary reports | Personal or identity data |
| Treasurer | Charge fees, ask to record club money | Approve what they created |
| Secretary | Member register, events, committee | Move money |
| Coach | Events, teams, attendance | Private details, money |
| Club member | Own record and fees, events | Other people's records, club money |

Nobody can grant a permission they do not hold, change their own access, or change the access of someone who can do more than they can. So an administrator can assign shareholders and read-only users, but only an owner can assign finance roles. An organization always keeps at least one owner.

A value the check does not know counts against access: it never satisfies an allow and never escapes a deny.

Field-level visibility (step 7) covers the identity number of a shareholder. Only people with `identity_document.read` for that record see it, and each view by someone else is logged. It is left out of approval requests.

Changing an approval or security policy is itself a request. It needs approval under the policy **currently** in force, so one person cannot weaken a control.

Birth dates, phone numbers, contacts and notes in a club's member register work the same way: only people with `person.manage` and the linked person get them. Nobody can link or unlink their own account to a person, because that link decides whose fees they may not approve ([ADR-0012](ADR/0012-clubs-on-the-same-platform.md)).

### Invitation links

Someone who may approve applications can make a link that lets people join at once. It has an expiry of at most 30 days, a use limit and optionally a role that the person could give themselves.

- The token has 256 random bits, comes after `#`, is stored only as a hash and is shown once.
- It stops working when it is revoked, or when the person who made it leaves or loses the right to give that role.
- It can't bring back someone suspended or removed, and it can't get around an approval policy that asks for more people or a certain role.
- Anyone who has the link can use it. A link for a powerful role should have one use and a short expiry.

### Platform administrators

They manage organizations, users, plans, announcements and other administrators under `/platform` ([ADR-0010](ADR/0010-platform-administration-and-plans.md)). Every address checks this on the server. Any other signed-in person gets 404.

- They see names, emails, status, counts and storage. They never see an organization's financial records, documents or identity details. A test reads every platform address and checks this.
- The log they see holds only account events and administrators' actions. Events inside an organization can hold amounts, so they are left out.
- Suspending an organization or deactivating a user deletes no records. Deactivating ends the person's sessions and blocks sign-in.
- Every change needs a fresh check and is audited. Those that affect a person or organization need a reason.
- Nobody can deactivate themselves, and one active administrator always remains, even under simultaneous requests.
- One administrator can add another alone. So a taken-over administrator account could add a second one and approve a 2FA reset with it. The 72-hour wait and the notices are what remain against that.

Access to an organization's data for support is not built. It would require a written justification, a second administrator's approval and an expiry time. It is read-only, visible to the organization, and fully audited.

## 3. Threats and controls

| Threat | Control |
|---|---|
| Cross-tenant access | Tenant context in every repository method, composite foreign keys, isolation tests |
| CSRF | `SameSite` cookies, plus `Origin` check on every state-changing request that could carry a cookie |
| Leaked API key or misled AI | One organization, reading and drafts only, an allow-list of routes, expiry, instant stop |
| XSS | React escaping, a content security policy that allows only this site's files and the hashed scripts of each built page, no raw HTML |
| SQL injection | Bound parameters only |
| SSRF | Outbound calls only to configured hosts. Users cannot supply a URL to fetch. |
| Forged or repeated webhook | Signature check on the raw body with that organization's key, timestamp limit, event ID unique per connection, amount and currency match |
| Double submission | `Idempotency-Key` required on financial commands |
| Insider changes a record after approval | The approval keeps the exact content and a trigger fixes it, immutable ledger |
| Malicious file | Type list checked by content, size limit, always downloaded as an attachment, shown as not scanned |
| Spreadsheet formula injection | Cells starting with `=`, `+`, `-` or `@` are escaped in text columns |
| Stolen Cloudflare account | Hardware-key 2FA, minimal API tokens, separate production account access |

## 4. Documents

Buckets are private. After a permission check, the API issues a signed download link and logs it. The link works for 60 seconds, and only for the person who asked. Identity documents also need a password or 2FA check from the last 5 minutes. Storage keys are random and contain no names. Identity documents need their own permission. A second person checks each version, never the one who uploaded it. A new version must be checked again.

No malware scanner is included with R2. Until one is chosen, files show as "not scanned" and staff see a warning. Scan results are added as separate records, because document versions never change.

## 5. Audit

- Each event records actor, organization, action, resource, result, time, request ID and changed fields.
- Events are written in the **same batch** as the change, so neither can exist without the other. Denied attempts are written separately.
- Triggers block changes and deletion.
- The nightly backup copies events to a locked bucket, because a database administrator could remove the triggers.
- Passwords, tokens, TOTP secrets, recovery codes and full identity numbers are never logged. A test checks this.

## 6. Secrets

| Name | Purpose |
|---|---|
| `AUTH_SECRET` | Signs cookies, email confirmation links and AI apps' connection requests, encrypts the secrets of AI apps, and hides emails in the sign-in log |
| `TOTP_ENCRYPTION_KEYS` | Versioned keys for TOTP secrets, and for the keys of each organization's email and SMS service |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | Google sign-in |
| `PAYMENT_CREDENTIAL_KEYS` | Versioned keys that encrypt each organization's payment credentials |

They are stored with `wrangler secret put`, or in `.dev.vars` locally, which Git ignores. Every environment has different values.

Each organization connects its **own** merchant account, so members' money goes straight to that organization and never to the platform. The credentials are encrypted in D1, can be replaced but never viewed, and are never logged.

An organization can also connect its own **email and SMS** service ([ADR-0015](ADR/0015-email-and-sms-services.md)):

- The key is encrypted for that organization and channel, so it can't be moved to another. It can be replaced or deleted, but nobody can read it again, and it is never logged.
- Only people who may change the organization can connect one, after a recent check.
- The companies' addresses are fixed in the code. Nobody can make the server call another address.
- People in a member register without an account get messages only if the organization turns that on, and never when their record says no. Many are children, so the page reminds the club to ask a parent first.
- Phone numbers are never logged or shown to others. A number is not confirmed with a code, so an SMS holds no amounts.

## 7. When something goes wrong

| Situation | First step | Then |
|---|---|---|
| An account may be taken over | Stop their keys and apps: sign them out everywhere on the platform page, which ends both, or deactivate the user there. In one organization, suspend the membership (Members), which blocks its keys. | Read the audit log for that person. Reverse wrong entries, never edit them. |
| The daily check finds a problem | Suspend the organization on the platform page, so nothing moves | Compare with the last backup. A rule was bypassed, so check who used the Cloudflare account. |
| A Cloudflare or GitHub token leaked | Revoke it there first | Create a new one, then review recent deployments and database queries. |
| An API key leaked | Stop it in the organization's settings | Read the audit log for `api_key` and for `via` with that key. |
| `AUTH_SECRET` leaked | Replace it. Everyone is signed out. | |
| `TOTP_ENCRYPTION_KEYS` leaked | Add a new key version. Keep the old one until everyone has set up 2FA again. | Ask everyone to set up 2FA again, and every organization to replace its email and SMS keys. |
| An organization's email or SMS key leaked | Delete the key on that company's website | Create a new one and save it in Settings. Check the company's bill. |
| Personal data was exposed | Close the access | Tell the affected organizations, and ask a lawyer about the duty to report. |

Write down here who to call before launch: owner, technical contact, lawyer.

## 8. Before real money is used

- [ ] Independent penetration test, with findings fixed
- [ ] Accountant review of the chart of accounts and statements
- [ ] Legal review (SRS Q5)
- [ ] Restore from backup tested on Cloudflare
- [ ] Contacts added to section 7
