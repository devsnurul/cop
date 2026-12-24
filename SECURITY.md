# Security Design

Status: implemented, except online payments (their webhooks, credentials and `PAYMENT_CREDENTIAL_KEYS`) and platform support access to an organization's data. Neither exists in v1.0.0. No independent security test has been done.

## 1. Authentication

| Area | Design |
|---|---|
| Library | Better Auth for passwords, sessions, email verification and OAuth. 2FA is a small module of our own on a vetted TOTP library. See [ADR-0004](ADR/0004-authentication.md). |
| Password hashing | scrypt from the runtime's native `node:crypto`, N=16384, r=8, p=5. Workers does not support native Argon2. |
| Sessions | Random token in a `__Host-` cookie: `HttpOnly`, `Secure`, `SameSite=Lax`. Only its hash is stored. Checked in D1 on each request, so revocation is immediate. |
| Mobile, later | The same sessions through a bearer token |
| Password lockout | Counted per email in D1, before the password is checked. After five wrong attempts sign-in locks for 1 minute, doubling up to 1 hour. It starts short because anyone who knows an email can cause it. Responses never reveal whether an account exists. |
| Password reset | Single-use token, hashed, valid 30 minutes. Revokes all other sessions. Does not bypass 2FA. |
| Email change | Needs a password or 2FA check from the last 5 minutes and a link sent to the new address. The change happens 72 hours after the request. Until then the old address stays in use, including for password reset, and it can cancel. Cancelling signs out every device. |
| Links in emails | The token comes after `#`, so it never reaches a server log |

### A site without email

With no `EMAIL_FROM`, passwords and email changes are off and Google is the only way in. Every notice that would be emailed is shown under Notifications instead. Someone who can't sign in doesn't see them, so a 2FA reset relies more on the other owners, who see the notice and can stop it. Anyone who takes over a person's Google account still needs their 2FA code, so 2FA matters more here.

### OAuth and OIDC

- Authorization Code flow with PKCE, `state` and `nonce`, and an exact list of redirect addresses.
- Accounts are identified by provider and provider subject, never by email.
- If the email already belongs to an account, sign-in stops and asks the user to sign in to that account first, then link.
- The last remaining sign-in method cannot be unlinked.

### Two-factor authentication

- 2FA state belongs to the **session** (`mfa_verified_at`), so password and OAuth users follow the same rules.
- Until 2FA is complete, a session can reach only the 2FA and sign-out endpoints.
- TOTP secrets are encrypted with AES-GCM using a versioned key from Worker secrets.
- **Replay:** the last accepted time step is stored. A code is accepted only if its step is newer, in one conditional update, so a code works once even under simultaneous requests.
- **Recovery codes:** ten codes of at least 128 bits, shown once, stored as hashes, used once.
- **Guessing:** wrong TOTP and recovery codes are counted together, per user, in D1. Five failures lock 2FA for 15 minutes, doubling each time, and the user is emailed. A new session does not reset the count.
- Disabling 2FA or regenerating codes requires fresh verification and sends an email.
- Privileged roles cannot be used without 2FA.
- **Step-up:** sensitive actions need 2FA within the last 5 minutes. These are approving money movement, changing ownership, changing roles, changing approval or security policies, reopening a period, exporting identity documents, and changing payout or payment provider details.

### Lost phone and lost recovery codes

Password reset does not help here, on purpose. Recovery is manual:

1. The user asks support, which checks their identity against documents already on file.
2. Two platform administrators approve. Neither can be the user.
3. The user, and the other owners of their organizations, are emailed. A 72-hour wait starts, and any of them can stop it.
4. 2FA is reset, all sessions end, and the user must enroll again before doing anything else.

Every step is audited. Organizations are advised to have at least two owners.

## 2. Authorization

Permissions are named `resource.action`, such as `distribution.approve`. Everything is denied unless allowed. Each check runs in this order:

1. Is the session valid, with 2FA where required?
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

Nobody can grant a permission they do not hold, change their own access, or change the access of someone who can do more than they can. So an administrator can assign shareholders and read-only users, but only an owner can assign finance roles. An organization always keeps at least one owner.

A value the check does not know counts against access: it never satisfies an allow and never escapes a deny.

Field-level visibility (step 7) covers the identity number of a shareholder. Only people with `identity_document.read` for that record see it, and each view by someone else is logged. It is left out of approval requests.

Changing an approval or security policy is itself a request. It needs approval under the policy **currently** in force, so one person cannot weaken a control.

### Platform administrators

They can see organization names, status and usage, but not financial records or documents. Support access requires a written justification, a second administrator's approval and an expiry time. It is read-only, visible to the organization, and fully audited.

## 3. Threats and controls

| Threat | Control |
|---|---|
| Cross-tenant access | Tenant context in every repository method, composite foreign keys, isolation tests |
| CSRF | `SameSite` cookies, plus `Origin` check on every state-changing request |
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
| `AUTH_SECRET` | Signs cookies and email confirmation links, and hides emails in the sign-in log |
| `TOTP_ENCRYPTION_KEYS` | Versioned keys for TOTP secrets |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | Google sign-in |
| `PAYMENT_CREDENTIAL_KEYS` | Versioned keys that encrypt each organization's payment credentials |

They are stored with `wrangler secret put`, or in `.dev.vars` locally, which Git ignores. Every environment has different values.

Each organization connects its **own** merchant account, so members' money goes straight to that organization and never to the platform. The credentials are encrypted in D1, can be replaced but never viewed, and are never logged.

## 7. When something goes wrong

| Situation | First step | Then |
|---|---|---|
| An account may be taken over | Suspend the membership (Members), or have the person sign out other devices | Read the audit log for that person. Reverse wrong entries, never edit them. |
| The daily check finds a problem | Suspend the organization on the platform page, so nothing moves | Compare with the last backup. A rule was bypassed, so check who used the Cloudflare account. |
| A Cloudflare or GitHub token leaked | Revoke it there first | Create a new one, then review recent deployments and database queries. |
| `AUTH_SECRET` leaked | Replace it. Everyone is signed out. | |
| `TOTP_ENCRYPTION_KEYS` leaked | Add a new key version. Keep the old one until everyone has set up 2FA again. | Ask everyone to set up 2FA again. |
| Personal data was exposed | Close the access | Tell the affected organizations, and ask a lawyer about the duty to report. |

Write down here who to call before launch: owner, technical contact, lawyer.

## 8. Before real money is used

- [ ] Independent penetration test, with findings fixed
- [ ] Accountant review of the chart of accounts and statements
- [ ] Legal review (SRS Q5)
- [ ] Restore from backup tested on Cloudflare
- [ ] Contacts added to section 7
