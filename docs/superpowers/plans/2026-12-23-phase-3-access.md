# Phase 3 Authentication and Access Implementation Plan

**Goal:** People can create an account, sign in safely with a password or Google, use 2FA, and have every permission checked by one engine.

**Architecture:** Better Auth handles passwords, sessions, verification and OAuth behind our own thin routes, so its endpoints are not exposed. A layer around its database adapter stores session tokens as hashes. 2FA, attempt limits and permissions are our own modules.

**Spec:** [SECURITY.md](../../../SECURITY.md), [DATABASE_DESIGN.md](../../../DATABASE_DESIGN.md), [ADR-0004](../../../ADR/0004-authentication.md)

**Execution:** in one session, by the author of the plan. Each part is tested before the next starts.

## Tasks

- [x] **3A. Accounts:** register, verify, sign in and out, reset and change password, Google, attempt limits, sessions, TOTP, recovery codes, step-up, audit events, email, and the screens for them
- [x] **3B. Permissions:** organizations, memberships and roles tables, the decision engine, custom roles, temporary grants
- [x] **3C. Account safety:** protected email change, manual recovery for a lost phone

## Review focus

Each has a test in the task that owns it.

- One TOTP code or recovery code sent twice at the same moment works once
- Parallel wrong guesses cannot pass the limit before the lock starts
- A session waiting for 2FA reaches nothing except 2FA and sign-out
- A stolen copy of the database contains no usable session token, reset token or recovery code
- Registering, resetting or signing in never reveals whether an email has an account
