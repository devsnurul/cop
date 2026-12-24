# ADR-0001: Separate API and web Workers

Status: proposed, 2026-12-23

**Decision:** Run a Hono API Worker and a Next.js web Worker on one hostname. The API holds all business rules. The web Worker forwards `/api/*` to it over a service binding, so the API has no public address.

**Alternatives**
- *Everything in Next.js:* one deployment, but the mobile API would be tied to the web framework and its Cloudflare adapter.
- *A Worker per business area:* independent scaling, but a financial action could no longer commit as one database batch.

**Later change:** the web Worker no longer runs Next.js. See [ADR-0008](0008-static-site-and-free-trial.md).

**Consequences:** Two deployments. The API is deployed first, because the web Worker links to it. A breaking API change must be released in two steps.
