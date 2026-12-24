# Deployment

Status: staging and production are deployed by hand, without email. Production runs at https://jointventure.space. The pipeline deploys nothing until the one-time setup in section 2 is done.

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
| `.github/workflows/mobile.yml` | A change in the phone app, or a tag `mobile-v*` | Builds the app and starts it on an emulator and a simulator. For a tag it publishes the unsigned files. The owner signs the `.apk` ([how](apps/mobile/README.md)) and puts it in the bucket `cop-downloads-production` as `joint-venture.apk`. |
| `.github/workflows/backup.yml` | Every night, or by hand | Copies the production database to a locked bucket |

Each deployment records the database restore point, applies migrations, deploys the API, deploys the web app, then calls the health check. It stops at the first failure.

After the first deployment, scheduled jobs can take about 15 minutes to start. Until then, notifications and emails wait in the `outbox` table.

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

Then run the API next to the database. A request makes several queries, so distance adds up: on staging this cut most requests from about 1 second to 0.3 to 0.6. Find where Cloudflare put the database, and set `placement.region` for that environment to the nearest cloud region. Staging is in Osaka (`KIX`), so it uses `aws:ap-northeast-3`. Production is in Tokyo (`NRT`), so it uses `aws:ap-northeast-1`.

```
npx wrangler d1 execute DB --remote --env staging --json --command "SELECT 1"   # see served_by_colo
```

**3. Create an API token** in the Cloudflare dashboard, limited to this account, with edit permission for Workers Scripts, D1, Workers R2 Storage and Queues. Use a different token for production.

**4. Set the secrets.** Run from `apps/api` and paste a value when asked. Generate each random value with `node -p "crypto.randomBytes(32).toString('base64')"`, and never reuse one between environments.

```
npx wrangler secret put AUTH_SECRET --env staging
npx wrangler secret put TOTP_ENCRYPTION_KEYS --env staging
npx wrangler secret put GOOGLE_CLIENT_SECRET --env staging
```

- `AUTH_SECRET`: a random value. Changing it signs everyone out.
- `TOTP_ENCRYPTION_KEYS`: `{"1":"<random value>"}`. To change the key, **add** `"2"` and keep `"1"`. Removing a key stops every organization's email and SMS service saved with it, and locks out everyone whose 2FA uses it, so keep a copy in a password manager.
- `GOOGLE_CLIENT_SECRET`: for Google sign-in, the only way in when there is no email. Create an OAuth client of type "Web application" in the Google Cloud console, with the redirect address `<APP_URL>/api/v1/auth/callback/google`. When the site moves to another address, add the new redirect address first, then change `APP_URL` and build the site with the same `SITE_URL`. People sign in again, and AI apps must reconnect. API keys keep working. While the Google app is in testing mode, only the test users listed in the console can sign in (100 at most). Publishing it needs a public home page and privacy policy.

**5. Set up email.** Add your domain to Cloudflare and turn on Email Sending for it. This needs the Workers Paid plan. To run without email, leave `EMAIL_FROM` empty: people then sign in with Google only, and notices stay in the app.

**6. Fill in GitHub**, under Settings:

| Where | Name | Value |
|---|---|---|
| Secrets and variables, Actions, Variables | `CLOUDFLARE_ACCOUNT_ID` | Your account ID. This switches deployment on, so add it last. |
| Environments, `staging`, Secret | `CLOUDFLARE_API_TOKEN` | The staging token |
| Environments, `staging`, Variable | `APP_URL` | `https://cop-web-staging.<your-subdomain>.workers.dev` |
| Environments, `staging`, Variable | `EMAIL_FROM` | The sender, such as `no-reply@your-domain`. Leave it out to run without email. |
| Environments, `staging`, Variable | `GOOGLE_CLIENT_ID` | The client ID from Google. Needed when there is no email. |
| Environments, `production` | The same names | Production values |

**7. Protect production.** In the `production` environment, add a required reviewer and allow only the `main` branch. In branch rules, require a pull request and passing checks on `main`.

**8. Name the first platform administrators.** They approve 2FA resets, and two are needed. 2FA is not required, but turn it on for these accounts. After the first has signed in, run this from `apps/api`. They can add the others on the platform page.

```
npx wrangler d1 execute DB --remote --env staging --command "INSERT INTO platform_admins (user_id, created_at) SELECT id, unixepoch() * 1000 FROM users WHERE email = '<their email>'"
```

**9. Turn on nightly backups** (production only). Create a separate bucket, lock its files for 90 days, and make a token that can only read D1 and write R2:

```
npx wrangler r2 bucket create cop-backups-production
npx wrangler r2 bucket lock add cop-backups-production --name keep-90-days --retention-days 90
npx wrangler r2 bucket lifecycle add cop-backups-production --name delete-after-a-year --expire-days 365
```

The bucket and its rules exist since 2026-12-24, with one copy made and restored by hand. What is left is the token and GitHub:

In GitHub, create an environment named `backup` that allows only the `main` branch and has **no** required reviewer. Add the secret `CLOUDFLARE_API_TOKEN` and the variable `BACKUP_BUCKET` with the bucket's name. Run the workflow once by hand and check that the file is there.

**10. Turn on alerts.** In the Cloudflare dashboard, under Notifications, add one for Worker errors and one for a queue backlog on `cop-outbox-dead-production`. The daily check also emails platform administrators.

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
| Long-term backup | Nightly copy to a separate bucket, locked for 90 days. It includes the audit log. |
| Documents | R2 versions are kept as separate objects and never overwritten |
| Restore test | Before launch, then every quarter |
| Daily cleanup | Old sign-in attempts, expired sessions, notifications after 180 days |
| Daily integrity check | Every entry balances, nobody holds fewer than zero units or shares, money owed to shareholders and money waiting for units agree with the ledger, no message is stuck. Problems are logged as `integrity.failed` and emailed to platform administrators. |
| Alerts | Set up in step 10: Worker errors and queue backlog |

### Restore

1. Stop writes: suspend the organizations, or roll out a version with the routes disabled.
2. For a recent mistake, use `npx wrangler d1 time-travel restore DB --env production --timestamp <time>`.
3. Otherwise create a new database, unzip the copy and run it into the new database with `npx wrangler d1 execute <new database> --remote --file backup.sql`. The nightly job already put it in an order that can be restored; a file you export yourself must first go through `node scripts/order-backup.mjs`, put its ID in `wrangler.jsonc`, and deploy.
4. Before opening again, compare the trial balance with the last known one, and check that the triggers exist: `SELECT COUNT(*) FROM sqlite_master WHERE type = 'trigger'`.

## 5. Costs

Prices from Cloudflare's documentation, checked 2026-12-23.

**The free plan is for a trial only.** v1.0.0 can run on it with Google sign-in and no email ([ADR-0008](ADR/0008-static-site-and-free-trial.md)). Its limits, checked 2026-12-24:

| Limit | Free plan | What it means here |
|---|---|---|
| CPU time per request | 10 ms | API requests used 3 to 104 ms on staging. None was stopped, but Cloudflare may stop some. |
| Email | Only to addresses verified in the account | No passwords |
| Database | 500 MB, with daily limits on rows read and written. Past those, the site stops until 00:00 UTC. | Fine for a small group |
| Point-in-time recovery | 7 days, not 30 | Turn on the nightly backup |
| Queues | 10,000 operations a day | About 3,000 notices |

R2 is free up to the amounts below, then it charges the card on the account. Move to Workers Paid before real money.

| Service | Included with Workers Paid ($5 per month) | Beyond that |
|---|---|---|
| Workers | 10 million requests, 30 million CPU ms per month | $0.30 per million requests, $0.02 per million CPU ms |
| D1 | 25 billion rows read, 50 million written per month, 5 GB | $0.001 per million read, $1 per million written, $0.75 per GB-month |
| Queues | 1 million operations per month | $0.40 per million |
| R2 | 10 GB, 1 million writes, 10 million reads per month (R2's own free tier) | $0.0185 per GB-month, $4.50 and $0.36 per million |

A first deployment for one organization should stay close to the $5 base. Email costs $0.35 per 1,000 after the first 3,000 each month. Domain, SMS, payment provider and malware scanning are separate costs.

## 6. Access

- Production deploys use a CI token limited to the resources it needs.
- Few people can access the Cloudflare account, and all use hardware-key 2FA. This access can bypass the ledger's triggers.
- Secrets are set with `wrangler secret put` and never stored in the repository.
