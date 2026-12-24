# ADR-0009: 2FA is optional

Status: accepted, 2026-12-24. Changes the rule in [ADR-0004](0004-authentication.md) that privileged roles need 2FA.

**Context:** The owner decided that nobody should be forced to use 2FA. Sensitive actions still need proof that the right person is at the keyboard. On a site without email, people have no password, so without 2FA they had no way to give that proof after five minutes.

**Decision**
1. **No role needs 2FA.** This includes owners and platform administrators, and people whose 2FA was reset.
2. **An organization can still require it** from all its members. This is off by default.
3. **Whoever turns on 2FA must use it,** at sign-in and for step-up. No other check replaces the code.
4. **Without 2FA, a new Google sign-in passes step-up.** It must be the Google account already linked to the same person, in the same session. The person returns to the page they were on.

**Alternatives**
- *Drop step-up for people without 2FA:* a stolen session could then approve payments.
- *Force Google to ask for the password:* Google does not support it.
- *Send `login_hint`:* it skips the account choice, so the check could pass without a click.

**Consequences**
- An account without 2FA is only as safe as its Google account and the computer it is used on. The remaining weakness is described in [SECURITY.md](../SECURITY.md#two-factor-authentication).
- No stored data changes. An organization that already approved the 2FA rule keeps it. `users.mfa_setup_required` is no longer read.
