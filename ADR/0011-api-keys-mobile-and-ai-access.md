# ADR-0011: API keys, mobile sign-in and AI tools

Status: accepted, 2026-12-24

**Context:** The owner wants to build a mobile app and connect AI tools. Both call the same API as the website, but without its cookies. The app keeps books about other people's money, so a leaked key or a misled AI must not be able to move it.

**Decision**
1. **A key acts for its owner, in one organization, and never for more.** Every use checks the owner's account, membership, current permissions and the organization's 2FA rule again.
2. **A list of allowed routes, not of forbidden ones.** A new route refuses keys until someone adds it. A test reads the route table and checks this. Keys can read, and with the `draft` scope ask for a contribution, withdrawal or expense. Someone else must still approve each one.
3. **A bearer request loses its cookies first.** Only then may it skip the Origin check. A wrong token is refused and never falls back to the signed-in browser.
4. **The mobile app gets a normal session** through the system browser, with a one-time code and PKCE. It is listed and can be ended like any other. The list of allowed app addresses is empty, so this is off until there is an app.
5. **AI tools use the Model Context Protocol** at `/api/v1/mcp`. Each tool is a request to our own route, so there is one set of checks. It has no sessions.
6. **Claude.ai and ChatGPT connect with OAuth 2.1**, through Better Auth's own provider plugin in the same version. A person chooses the organization and the scope each time. Tokens are random text stored as hashes, and disconnecting stops them at once.

**Alternatives**
- *The official MCP library:* far larger than the small part of the protocol we need, and it expects to manage sessions.
- *Signed tokens (JWT):* no database read, but a revoked one would work until it expires.
- *Apps described by a web address (CIMD), which newer MCP clients prefer:* our server would have to fetch an address that a stranger chose, which SECURITY.md forbids. Apps register themselves instead.
- *Our own OAuth server:* too easy to get wrong.

**Consequences**
- The OAuth plugin is built once when the Worker starts. Building it for each request took more than the free plan's 10 ms.
- An AI that reads names and notes can be misled by text a user typed. It can still only read, or draft something a person checks.
- Tokens are bound to `APP_URL`. When the hostname changes, AI apps must connect again. API keys keep working at the new address.
- Anyone can register an app. That gives it nothing, and unused ones are limited in number and deleted after an hour.
