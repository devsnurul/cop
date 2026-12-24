# ADR-0010: Platform administration and plans

Status: accepted, 2026-12-24

**Context:** The owner runs one site for many organizations, needs to manage and monitor it, and wants to charge for it later. Organizations must be able to trust that this person cannot read their books.

**Decision**
1. **Administrators see counts, never content.** Platform replies are built from their own queries and schemas. They hold no financial data, documents or identity details, and the platform log leaves out events inside organizations.
2. **Everyone else gets 404** on every platform address.
3. **A plan is limits, never a price.** The owner decided on 2026-12-24 that the service stays free. The unused `price` column is always empty. The limits are: active members, funds and storage. Every organization starts on `free` with 1,000 members, 200 funds and 5 GB. Only an administrator changes a plan.
4. **Database triggers enforce the limits,** in the same transaction as the new row. A check in the API alone would let two simultaneous requests both take the last place.
5. **A limit only stops additions.** Lowering a plan below current use removes nothing.

**Alternatives**
- *Limits in code:* changing one would need a deployment.
- *A counter for each organization:* faster, but it can drift from the real rows.
- *Billing now:* not asked for, and it depends on choices the owner has not made.

**Consequences**
- Each new member, fund or file counts the organization's existing ones. That is cheap at these limits.
- The Worker cannot read the dead-letter queue, so "failed messages" are those not delivered after an hour.
- Search reads every organization or user. Add a search index when there are tens of thousands.
