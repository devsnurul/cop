# Deployment

Status: the pipeline is written. Nothing is deployed until the one-time setup in section 2 is done.

## 1. Environments

| Environment | Data | Deployed by |
|---|---|---|
| Local | Marked sample data, Wrangler local runtime | Developer |
| Test | Created and destroyed in each CI run | CI |
| Staging | Marked sample data, never copied from production | Automatic on merge to `main` |
| Production | Real | Manual approval of a tested release |

Each deployed environment has its own Workers, D1 database, R2 buckets, queues and secrets. Sample data scripts refuse to run in production.

## 2. Releases

| File | Runs on | Does |
|---|---|---|
| `.github/workflows/ci.yml` | Every pull request, and before every deployment | Types, lint, tests, rule tests, both builds, migration check |
| `.github/workflows/deploy.yml` | Merge to `main` | Checks, then deploys to **staging** |
| `.github/workflows/deploy.yml` | "Run workflow" on `main` | Checks, then deploys to **production**. Refused unless the same commit already reached staging. |

Each deployment records the database restore point, applies migrations, deploys the API, deploys the web app, then calls the health check. It stops at the first failure.

Until the setup below is done, the deploy step is skipped and only the checks run.

### One-time setup

**1. Create the Cloudflare resources.** Run from `apps/api` after `npx wrangler login`. Repeat with `production` when you are ready for it.

```
npx wrangler d1 create cop-staging
npx wrangler r2 bucket create cop-documents-staging
npx wrangler queues create cop-outbox-staging
npx wrangler queues create cop-outbox-dead-staging
```

**2. Add the database ID** printed by the first command to `apps/api/wrangler.jsonc`, in place of `REPLACE_WITH_STAGING_ID`. It is not a secret.

**3. Create an API token** in the Cloudflare dashboard, limited to this account, with edit permission for Workers Scripts, D1, Workers R2 Storage and Queues. Use a different token for production.

**4. Set the secrets.** Run from `apps/api` and paste a value when asked. Generate each random value with `node -p "crypto.randomBytes(32).toString('base64')"`, and never reuse one between environments.

```
npx wrangler secret put AUTH_SECRET --env staging
npx wrangler secret put TOTP_ENCRYPTION_KEYS --env staging
npx wrangler secret put GOOGLE_CLIENT_SECRET --env staging
```

- `AUTH_SECRET`: a random value. Changing it signs everyone out.
- `TOTP_ENCRYPTION_KEYS`: `{"1":"<random value>"}`. To change the key, **add** `"2"` and keep `"1"`. Removing a key locks out everyone whose 2FA uses it, so keep a copy in a password manager.
- `GOOGLE_CLIENT_SECRET`: only for Google sign-in. Create an OAuth client of type "Web application" in the Google Cloud console, with the single redirect address `<APP_URL>/api/v1/auth/callback/google`.

**5. Set up email.** Add your domain to Cloudflare and turn on Email Sending for it. Until then no one can confirm an email, so no one can sign in.

**6. Fill in GitHub**, under Settings:

| Where | Name | Value |
|---|---|---|
| Secrets and variables, Actions, Variables | `CLOUDFLARE_ACCOUNT_ID` | Your account ID. This switches deployment on, so add it last. |
| Environments, `staging`, Secret | `CLOUDFLARE_API_TOKEN` | The staging token |
| Environments, `staging`, Variable | `APP_URL` | `https://cop-web-staging.<your-subdomain>.workers.dev` |
| Environments, `staging`, Variable | `EMAIL_FROM` | The sender, such as `no-reply@your-domain` |
| Environments, `staging`, Variable | `GOOGLE_CLIENT_ID` | Only for Google sign-in |
| Environments, `production` | The same names | Production values |

**7. Protect production.** In the `production` environment, add a required reviewer and allow only the `main` branch. In branch rules, require a pull request and passing checks on `main`.

**8. Name the first platform administrators.** They approve 2FA resets, and two are needed. After each has registered and turned on 2FA, run this from `apps/api`:

```
npx wrangler d1 execute DB --remote --env staging --command "INSERT INTO platform_admins (user_id, created_at) SELECT id, unixepoch() * 1000 FROM users WHERE email = '<their email>'"
```

## 3. Migrations and rollback

- Migrations must work with both the old and the new code: add first, remove in a later release.
- **Code problem:** roll back to the previous Worker version. The database stays as it is.
- **Data problem:** write a corrective migration, or post reversing entries.
- **Restore from bookmark:** last resort only. It rewinds **every** organization and loses everything written since, so stop writes first.

Generated Drizzle migrations do not include triggers. Triggers are written by hand, and a test confirms each one exists. SQLite sometimes changes a table by rebuilding it, which drops its triggers, so this test matters.

## 4. Backup and monitoring

| Item | Plan |
|---|---|
| Point-in-time recovery | D1 Time Travel, 30 days on the paid plan |
| Long-term backup | Weekly database export to a separate R2 bucket |
| Documents | R2 versions are kept as separate objects and never overwritten |
| Restore test | Before launch, then every quarter |
| Daily cleanup | Old sign-in attempts, expired sessions, expired report files |
| Daily integrity check | Trial balance is zero, units and shares agree with their history, no unmatched payments |
| Alerts | Integrity failure, error rate, failed webhooks, queue backlog, database above 5 GB |

## 5. Costs

Prices from Cloudflare's documentation, checked 2026-12-23.

**The free plan is not enough for production.** It allows 10 ms of CPU per request and 50 database queries per invocation. One password hash with the chosen settings took about 200 ms on the development computer. Free is fine for early experiments.

| Service | Included with Workers Paid ($5 per month) | Beyond that |
|---|---|---|
| Workers | 10 million requests, 30 million CPU ms per month | $0.30 per million requests, $0.02 per million CPU ms |
| D1 | 25 billion rows read, 50 million written per month, 5 GB | $0.001 per million read, $1 per million written, $0.75 per GB-month |
| KV | 10 million reads, 1 million writes per month | $0.50 and $5 per million |
| Queues | 1 million operations per month | $0.40 per million |
| R2 | 10 GB, 1 million writes, 10 million reads per month (R2's own free tier) | $0.0185 per GB-month, $4.50 and $0.36 per million |

A first deployment for one organization should stay close to the $5 base. Email costs $0.35 per 1,000 after the first 3,000 each month. Domain, SMS, payment provider and malware scanning are separate costs.

## 6. Access

- Production deploys use a CI token limited to the resources it needs.
- Few people can access the Cloudflare account, and all use hardware-key 2FA. This access can bypass the ledger's triggers.
- Secrets are set with `wrangler secret put` and never stored in the repository.
