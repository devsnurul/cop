# ADR-0003: Ledger rules enforced by the database

Status: proposed, 2026-12-23

**Decision:** Triggers and constraints enforce balancing, immutability, exact reversals, open periods, holdings, distribution locks, independent approval and tenant matching. Services check the same rules first to give clear errors. Each command commits as one D1 `batch()`, with guard rows that re-check assumptions.

**Alternatives**
- *Rules only in code:* simpler, but any bug or manual query could corrupt the books unnoticed.
- *A Durable Object per organization to serialize writes:* strong ordering, but another system to run. Guards already gave correct results in simultaneous-request tests.

**Consequences:** Triggers are written by hand and need a test that they exist. `INSERT OR REPLACE` and `UPDATE OR REPLACE` skip delete triggers in SQLite, so they need their own triggers. Moving to PostgreSQL means rewriting them.
