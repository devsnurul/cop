# ADR-0007: Each organization uses its own payment account

Status: proposed, 2026-12-23

**Decision:** Each organization connects its own merchant account. Its credentials are encrypted in D1, and its webhooks arrive at an address that identifies the connection.

**Alternatives**
- *One platform merchant account:* easier for organizations to start, but the platform would hold other people's money. The brief says it must not act as a custodian.

**Consequences:** Each organization needs its own agreement with a payment provider before it can take online payments. Manual payments work without one. The platform must protect the credentials it stores.
