# Joint Venture

It was called Combination of Power up to v1.0.0. Package, Worker and database names still start with `cop`.

A multi-tenant platform for organizations that pool money, invest it, and share the results. It covers membership, shareholding, pooled and individual investments, double-entry accounting, approvals, profit distribution and reporting. Sports clubs, social clubs and associations use it for their member register, fees, money, events, teams and committee. The base currency is BDT.

**Status: v1.8.0, released 2026-12-25, live at https://jointventure.space. Everything in Phases 1 to 7 that needs no outside account is built, plus a platform admin panel, invitation links, API keys, an MCP server for AI tools, clubs and associations, Excel and CSV uploads, opening balances from old books, an installable website, and a phone app ([apps/mobile](apps/mobile/README.md)): an Android file from the website, and an iPhone app that is not in the App Store yet. It is free for everyone, with no paid version. Google sign-in only, no emails, and not for real money yet. Not included: online payments, .xlsx downloads and virus scanning.** If it helps you, you can [buy the maker a coffee](https://jointventure.space/support). Progress is tracked in [DEVELOPMENT_ROADMAP.md](DEVELOPMENT_ROADMAP.md).

## Documents

| Read this | For |
|---|---|
| [SRS.md](SRS.md) | What the system must do, the financial rules, and the open questions |
| [ARCHITECTURE.md](ARCHITECTURE.md) | How the system is built and why |
| [DATABASE_DESIGN.md](DATABASE_DESIGN.md) | Tables, ledger rules and D1 limits |
| [SECURITY.md](SECURITY.md) | Authentication, authorization, audit and threats |
| [API_SPECIFICATION.md](API_SPECIFICATION.md) | API conventions and endpoints |
| [DEVELOPMENT_ROADMAP.md](DEVELOPMENT_ROADMAP.md) | Phases, acceptance criteria and progress |
| [DEPLOYMENT.md](DEPLOYMENT.md) | Environments, releases, backups and costs |
| [ADR/](ADR/) | Individual architecture decisions |
| [design-checks/](design-checks/) | The database rules in SQL, and the test that proves them |

## Requirements for development

- Node.js 22.19 or later (required by Wrangler 4)
- A Cloudflare account, for staging and production only. Local development uses Wrangler's local runtime.

## Run it locally

```
npm ci
npm run dev:api     # http://localhost:8787, also creates the local database
npm run dev:web     # http://localhost:3000, in a second terminal
```

Open http://localhost:3000 and create an account. Emails are not sent: Wrangler saves each one as a text file and prints its path in the API terminal. The first run creates local secrets in `apps/api/.dev.vars`, which Git ignores. No Cloudflare account is needed.

| Command | Does |
|---|---|
| `npm test` | API tests, on Cloudflare's local runtime |
| `npm run test:rules` | Tries to break the financial database rules |
| `npm run typecheck` | Types. Run once before `npm run lint`, which needs the generated types. |
| `npm run lint` | Lint |
| `npm run build` | Builds both apps |
| `npm run db:generate -w @cop/api` | Creates a migration after a change to `schema.ts` |

## License

Copyright (C) 2026 devsnurul and contributors.

Joint Venture is free software under the GNU Affero General Public License, version 3 only ([LICENSE](LICENSE)). You may use, change and share it. If you let other people use a changed version over a network, you must offer them its source code under the same license. There is no warranty.

The fonts in [apps/web/app/fonts](apps/web/app/fonts/) keep their own license, the [SIL Open Font License 1.1](apps/web/app/fonts/OFL.txt).
