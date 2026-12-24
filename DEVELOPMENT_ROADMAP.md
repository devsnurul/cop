# Development Roadmap and Progress

This is the project's progress tracker. A box is ticked only when the work exists and its tests pass.

| Phase | State |
|---|---|
| 1. Discovery and architecture | Approved 2026-12-23. Q1 and Q7 to Q10 answered the same day. |
| 2. Foundation | Built. Deployment waits for a Cloudflare account. |
| 3. Authentication and access | Built. Real Google sign-in and email delivery need accounts. |
| 4. Organizations and membership | Built and tested locally. Not deployed. |
| 5. Financial core | In progress: 5a and 5b built and tested locally |
| 6. Financial intelligence | Not started |
| 7. Completion | Not started |

## Phase 1: Discovery and architecture

- [x] Inspect the repository and environment
- [x] Check Cloudflare limits and pricing
- [x] Test the ledger rules on D1's local runtime
- [x] Write requirements, architecture, database, security, API and deployment documents
- [x] Owner answers Q2 (no self-approval) and confirms unequal and partial contributions
- [x] Review findings 1 to 20 resolved in the design
- [ ] Owner answers Q1 and Q7 to Q10 in [SRS.md](SRS.md#7-open-questions)
- [x] Owner approves the architecture

## Phase 2: Foundation

- [x] Git repository, npm workspaces, strict TypeScript, linting
- [x] API Worker with validation, errors, logging, request IDs and health check
- [x] D1 with migrations; R2; outbox and queue
- [x] Web Worker with the design system and base components
- [x] OpenAPI generation
- [x] CI: types, lint, tests, build, migration check
- [x] Deployment pipeline for staging and production
- [x] First staging deployment, 2026-12-24 (see the setup in [DEPLOYMENT.md](DEPLOYMENT.md#one-time-setup))

**Done when:** a fresh clone runs locally with documented commands, CI passes, and one test request travels from the web app through the API to D1.

## Phase 3: Authentication and access

- [x] Email and password, verification, reset, lockout
- [x] Google sign-in and safe account linking
- [x] TOTP, recovery codes, step-up, 2FA lockout
- [x] Protected email change and manual account recovery
- [x] Session list and revocation
- [x] Permission engine, roles, grants
- [x] Audit events
- [x] Strict content security policy, before any page takes a password

- [x] Screens for all of these except roles, grants and support's 2FA resets, which come with the organization and platform screens
- [x] Google sign-in tried with a real Google account, on staging (2026-12-24)
- [ ] Emails delivered from a real domain

**Done when:** tests prove a TOTP code and a recovery code each work only once under simultaneous use, 2FA locks after five wrong codes across several sessions, a matching email never links accounts automatically, and explicit deny always wins.

## Phase 4: Organizations and membership

- [x] Organizations, policies, switching
- [x] Screens for roles, grants and 2FA resets
- [x] Field-level visibility (ACL-3): the identity number of a shareholder
- [x] Applications and review
- [x] Approval engine: amounts, steps, several approvers, delegation
- [x] Emails to approvers for new and overdue requests
- [x] Screens for organizations, members, applications and approvals
- [x] Shareholder registration, nominees and agreements
- [x] Documents: private files, versions, checks by a second person, one-minute links

**Done when:** an automated test calls every organization endpoint as a member of another organization and gets no data, creators cannot approve their own requests, one person cannot complete two steps, and an approval policy cannot be changed by one person.

**Left for later:** virus scanning (no scanner chosen), document retention periods (open question Q6), closing a shareholder record (needs holdings from Phase 5), amounts in the approval rule screen (Phase 5), and limits such as hours or departments in the role screen (they work through the API).

## Phase 5: Financial core

Built in this order, because each step depends on the one before.

- [x] Install the tested rules in the API (migration 0007), with a test that both copies are identical
- [x] 5a. Money, accounts, journal, periods, trial balance, repeat-safe commands
- [x] 5b. Organization shares: classes, issue, transfer, cancel, history
- [x] 5c. Pools, units, investments, valuations
- [x] 5d. Commitments, contributions, withdrawals
- [x] 5e. Manual payments and reconciliation
- [ ] 5f and 5g. Online payments. **Moved to after v1.0.0:** they need a merchant account to build and test against.

**Done when:** rules FIN-1 to FIN-6 and FIN-10 to FIN-15 and FIN-18 have passing tests, including simultaneous and repeated requests, and a trial balance is zero after a randomized sequence of operations.

Importing opening balances came with v1.5.0.

## Phase 6: Financial intelligence

- [x] Profit and loss, distributable profit
- [x] Distributions
- [x] Financial statements
- [x] Dashboards and analytics
- [x] Forecasting and risk concentration
- [ ] An accountant has reviewed a worked example

**Done when:** FIN-7 to FIN-9, FIN-16 and FIN-17 have passing tests, including two distributions approved at once, statements agree with the ledger, and an accountant has reviewed a worked example.

## Phase 7: Completion

- [x] Notifications in the app and by email, with preferences
- [x] CSV exports, and PDF through the browser
- [x] Platform administration: overview, suspend and activate organizations, 2FA resets
- [x] Walkthrough of the money flow in a real browser, and an accessibility scan of 24 pages, 20 of them in dark mode too (by hand, not in CI)
- [x] Speed with 50,000 entries in one fund: most requests under 0.6 s and the dashboard 1.2 s, on the development computer
- [x] Backup, restore order and daily integrity check, tested locally
- [x] Staging on Cloudflare: deployed, and the money flow, notifications, private files and ledger rules checked with sample data (2026-12-24)
- [x] Backup and restore on Cloudflare, with sample data (2026-12-24)
- [x] Free trial: a site of plain files, Google-only sign-in, security notices in the app
- [x] Sign-in with a real Google account, on staging
- [x] Production deployed, empty (2026-12-24)
- [x] Google sign-in with 2FA on production (2026-12-24)
- [ ] Google app published, which needs a public privacy policy. Until then only listed test users can sign in, 100 at most.
- [x] v1.0.0 tagged as a free trial release (2026-12-24)
- [ ] After the trial: email delivery, alerts, deployment through GitHub
- [ ] Items in [SECURITY.md](SECURITY.md#8-before-real-money-is-used)

### v1.1.0, Joint Venture

- [x] New name, logo, design, landing page and search data
- [x] Every page redesigned and checked in a browser with sample data
- [x] 2FA optional, with a fresh Google sign-in for sensitive actions
- [x] Super admin panel, plans with limits (never a price), announcements
- [x] Free for everyone, with a "Buy me a coffee" page for gifts by bKash or Nagad
- [x] Invitation links
- [x] API keys, MCP server and OAuth for AI apps, sign-in for a mobile app (off until an app exists)
- [x] Two rounds of internal security review. This does not replace an independent test.
- [x] Google confirmation tried with a real account on staging (2026-12-24)
- [x] Released to https://jointventure.space (2026-12-24)
- [ ] Claude and ChatGPT connected to the live site
- [x] Mobile sign-in page on the website
- [ ] A privacy policy approved by the owner, so Google can open sign-in to everyone

### v1.2.0, clubs and associations

- [x] Organization types and features
- [x] Member register, fees, club money, events, teams, matches and committee, in the API and on the website
- [x] Internal security review, with its findings fixed
- [x] Migration, club flow and investment flow run on staging (2026-12-24)
- [x] Released to https://jointventure.space (2026-12-24)
- [x] A warning for approvers when a payment may have been entered twice
- [x] Locked backup bucket, with a first copy of production restored as a test
- [ ] Nightly backup running, which needs a Cloudflare token in GitHub
- [ ] A real club has used it for a month
- [ ] An accountant has checked the cash basis for fees

### v1.3.0, uploads and the installable app

- [x] Excel and CSV upload for members, bank lines, fee payments, club money and contributions
- [x] A reference that already waits for approval is refused, so a file sent twice adds nothing twice
- [x] Several payments approved together, and one unread notice an hour instead of one for each line
- [x] Installable app with an offline page
- [x] Released to https://jointventure.space (2026-12-24)
- [ ] Upload tried with files saved by Microsoft Excel and Google Sheets
- [ ] Installed on a real Android phone and a real iPhone

### v1.4.0, uploads for shareholders and entries

- [x] Excel and CSV upload for shareholders and accounting entries
- [x] An equal entry is refused while the first waits or is posted, and shareholders in the register are skipped
- [x] Shareholder registrations and entries can be approved together
- [x] Released to https://jointventure.space (2026-12-24)

### v1.5.0, opening balances from old books

- [x] One request for each fund and one for the organization itself, posted as one balanced entry
- [x] Holders get their units in the same batch, and investments keep their cost
- [x] Once only, in an empty fund, and it can be reversed until something else happens there
- [x] The cash flow statement and shareholder statements show it as money from before
- [x] Released to https://jointventure.space (2026-12-24)
- [ ] An accountant has checked a real change-over

### v1.6.0, email and SMS services

- [x] Each organization connects its own Brevo, Resend, SendGrid, Alpha SMS, BulkSMSBD or Twilio account
- [x] Choice of notices, a daily limit, a test message and a list of the last messages
- [x] Members add their own number, and can turn each channel off
- [x] Released to https://jointventure.space (2026-12-24)
- [ ] A real message delivered through each company

### v1.7.0, messages to the member register

- [x] Announcements and event changes by email and SMS to people without an account, when the club turns it on
- [x] "No messages" for each person, and one message for a family that shares a number
- [x] Released to https://jointventure.space (2026-12-25)

### v1.8.0, the phone app and pages people can find

- [x] App for Android and iPhone in `apps/mobile`, with sign-in in the phone's browser
- [x] Android file on the website, and an install page for every device
- [x] Guides for investment groups, clubs and somitis, two of them in Bangla, from keyword research (`docs/marketing`)
- [x] Released to https://jointventure.space (2026-12-25)
- [ ] Privacy page and account deletion, which both stores need
- [ ] Google Play and App Store (developer accounts), push notifications (Firebase)

**Done when:** staging has run a full cycle from membership to paid distribution, and every pre-launch item is complete.

## Needed from the owner

| Item | Needed by |
|---|---|
| Architecture approval | Phase 2 |
| Answers to Q1 and Q7 to Q10 | Phase 5 |
| Node.js 22.19 or later on the development computer | Phase 2 |
| GitHub repository | Phase 2 |
| Cloudflare on Workers Paid, and a domain | Before real money. The trial runs without them. |
| Google OAuth client | v1.0.0. It is the only way to sign in during the trial. |
| Accountant | Before Phase 5 is accepted |
| Payment merchant account, one per organization | Phase 5g |
| Legal advice | Before launch |
