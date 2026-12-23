# ADR-0002: One shared D1 database with a tenant key

Status: proposed, 2026-12-23

**Decision:** All organizations share one database per environment. Every tenant table has `org_id` in its primary key, and foreign keys between tenant tables include it.

**Alternatives**
- *One database per organization:* stronger isolation and separate restores. But Workers bind databases at deployment time, so each new organization would need a deployment, and users who belong to several organizations would span databases.

**Consequences:** Isolation depends on our code and constraints, so it needs a test for every endpoint. The 10 GB limit is shared. A restore affects everyone.

**Revisit when:** the database reaches 5 GB, or a customer needs physical separation.
