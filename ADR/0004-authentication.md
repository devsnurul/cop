# ADR-0004: Better Auth, with our own second factor

Status: accepted and implemented, 2026-12-23

**Decision:** Use Better Auth for passwords, sessions, email verification and OAuth. Build TOTP and recovery codes as a small module on a vetted TOTP library. Do not use Better Auth's 2FA plugin.

**Why not the plugin:** In version 1.7.31 it does not meet three requirements.
- Recovery codes are stored as a readable or encrypted list, not as hashes.
- Its table has no field for the last code used, and its verify endpoint shows no check for a repeated code.
- Its sign-in check lists only the email, username and phone sign-in paths, so OAuth users would not be challenged. The brief requires the same policy for both.

**Alternatives**
- *Hosted identity service:* less code, but a recurring cost and user data held by a third party.
- *Write all authentication ourselves:* full control, but much more security-critical code.

**Password hashing:** scrypt, because Workers has no native Argon2. The project brief allows a vetted alternative. An Argon2 WebAssembly build is possible but adds a dependency to the most sensitive code.

**Consequences:** We own the 2FA code, so it needs simultaneous-use tests and focus in the penetration test. A search of 1.7.31 found no option to hash stored session tokens, so Phase 3 must add that.

## Added during implementation

- **Our own routes.** Better Auth's endpoints are not exposed, except the Google callback. This keeps one error format and one place for limits.
- **Session tokens.** Better Auth stores them as they are. A layer around its database adapter stores only the hash. Check it after every Better Auth update; `accounts.test.ts` fails if a usable token is stored.
- **Google.** Better Auth's built-in Google provider sends no `nonce`, so Google uses its generic OpenID Connect adapter. Other providers can be added the same way.
- **Email.** Cloudflare Email Service, because it needs no extra key and works locally.
