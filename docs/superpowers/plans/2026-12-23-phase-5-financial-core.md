# Phase 5 Financial Core Implementation Plan

**Goal:** Money, ownership and investments are recorded once, exactly, and only after the right people approve.

**Architecture:** Every business record posts through one function, `postEntry`, in the same batch as the record itself. Triggers refuse anything that breaks a financial rule. Holdings and balances are always calculated, never stored.

**Spec:** [SRS.md](../../../SRS.md) section 4 onward, [DATABASE_DESIGN.md](../../../DATABASE_DESIGN.md) sections 2 to 4, [ADR-0005](../../../ADR/0005-pools-and-units.md)

**Execution:** in one branch, by the author of the plan. Each part is tested before the next starts.

## Tasks

- [x] **5a. Ledger:** accounts, periods, entries by hand, reversals, trial balance, `Idempotency-Key`
- [x] **5b. Organization shares:** classes, issue, transfer, cancel, holdings on any date
- [ ] **5c. Funds and investments:** pools, units, investments, valuations, unit price
- [ ] **5d. Capital:** commitments, contributions, withdrawals
- [ ] **5e. Manual payments and reconciliation**
- [ ] **5f. Payment provider interface** with a test provider
- [ ] **5g. First real provider** (needs a merchant account)

## Rules that cannot be switched off

- An entry or share change takes effect only after someone other than its creator approves it. Nobody approves a change to their own shares.
- Accounts that must match other records (`CONTROL_KEYS`) never take entries by hand.
- Only an entry made by hand can be reversed by hand. Others are corrected through the record they belong to.
- A period closes only after every earlier one is closed. Reopening it needs approval.
