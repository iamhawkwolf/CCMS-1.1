# Production checklist (T29)

What code now does for you, and the steps that need **your own accounts or infrastructure**. Work down the list; tick each when done. The "Check" line says how to prove it.

## Built in code

| Need | What exists | How to see it |
|---|---|---|
| Health check | `GET /api/health` (public, up or down). `GET /api/health?deep=1` with `Authorization: Bearer <CRON_SECRET>` also reports a stopped scheduler, failing jobs, half-applied migrations and settings problems (names, not values); answers 503 on any. | `curl -s https://your-domain/api/health` |
| Settings check | `npm run env:check` lists missing or weak settings the way a live server needs them. The server also logs the problems at start-up (`[config]` lines). | Run it with your production variables set. |
| Error pages | Branded 404, error and last-resort pages; visitors see a reference, never technical text. | Open `/nope`. |
| Error alerts | Every unhandled server error is logged as one JSON line; set `ERROR_WEBHOOK_URL` (a Slack or Discord incoming webhook, or your own URL) and each one is posted there, with no request body, cookies, query string or user data. | Set the variable, then cause an error in a test environment. |
| Security headers | `nosniff`, frame limits, referrer policy, permissions policy and HSTS on every response. | Browser dev tools, Network, Response headers. |
| Rate limits | Sign-in, password reset and change, joiner uploads, acknowledgement and leave links (already), and now every public link download (shared letters, vault files, invoices, reports) and the unsubscribe button: 80 requests per hour per address, then a 30-minute lock. | Hit a public link 81 times quickly. |
| Security pass | `src/lib/ops/routes.test.ts` fails the build if any route handler neither checks who is asking nor appears in the short, reasoned list of public ones. Tenant scoping (`clientScope`) and role checks (`requireCan`) were already the pattern; this test keeps new routes in line. | `npm test` |
| Load check | `npm run load:check` builds 50 clients, 500 profiles, 1,000 tasks and 1,000 employees in one throw-away consultancy, times search, analytics and list screens, then deletes it. It refuses to run against a remote database. | See "Load check" below. |
| Scheduler | `/api/cron` (secret protected) or `npm run worker`; the health check goes red when delivery has not run for 10 minutes. | Stop the scheduler and watch `?deep=1`. |

## Steps that need you

### 1. Decide the server (T29.1)
Two options (see `docs/roadmap-and-decisions.md`):
- **One small server in Mumbai** (Docker, fixed IP, no upload size or time limits, the worker runs natively, an AI model can sit beside it later). You apply updates and look after backups. Recommended for the privacy promise.
- **Vercel + Neon + Blob**: quickest, nearly free to start. Needs Vercel **Pro** for commercial use, and outbound addresses change, so clients that allow only known IPs cannot allow-list you unless you buy static IPs. Uploads are capped at about 4 MB.
Record your choice in `docs/roadmap-and-decisions.md`.

### 2. Domain and HTTPS (T29.2)
1. Buy or pick a domain, for example `app.yourcompany.in`.
2. Add it at your host (Vercel: Project > Domains; own server: point an A record at the server and put Caddy or nginx in front for automatic HTTPS).
3. Set `APP_URL=https://app.yourcompany.in`. Every emailed link is built from it.
4. **Check:** the address opens with a padlock; `http://` redirects to `https://`; `npm run env:check` shows no `APP_URL` error.

### 3. Settings on the live server
Set every variable in `.env.example` that applies. The must-haves: `DATABASE_URL` (hosted), `SESSION_SECRET`, `ENCRYPTION_KEY` (**back it up**), `CRON_SECRET`, `APP_URL`, `EMAIL_PROVIDER=resend` and its keys, file storage (`BLOB_READ_WRITE_TOKEN` or a persistent `UPLOAD_DIR`). Turn **off** `DEMO_MODE` and `ALLOW_SIGNUP` unless you want them. Then `npm run db:deploy` once, and create the first admin with `npm run admin:create`. **Check:** `npm run env:check` is clean (WhatsApp may stay "console" until Meta approves your templates).

### 4. Backups and a tested restore (T29.3)
Backups protect against mistakes and failures only if a restore is proven.
1. **Database.** Neon keeps a rolling history you can restore from to any moment within your plan's window (check the window on your plan; it is short on free plans), and you can branch from a past point. Also take your own copy nightly, because it survives losing the Neon account: a scheduled job running `pg_dump --format=custom "$DATABASE_URL" > backup-$(date +%F).dump`, copied to storage in a different account (an R2 or S3 bucket, or your own disk), keeping 30 days.
2. **Files.** Vercel Blob or your `UPLOAD_DIR` is not in the database dump. Copy it nightly too (`rclone sync` to the same off-site bucket works for both Blob-compatible S3 stores and a folder).
3. **Keys.** `ENCRYPTION_KEY` and `SESSION_SECRET` in your password manager. Without `ENCRYPTION_KEY`, restored ID and bank numbers cannot be read.
4. **Prove the restore** (do this before your first client, then every quarter): create a spare empty database, run `pg_restore --no-owner --dbname "$SPARE_URL" backup.dump`, start the app against it with the same `ENCRYPTION_KEY`, sign in, open a client, an employee's masked ID, a resume download. Note the date and how long it took in the runbook. **Never test a restore against the live database.**

### 5. Error tracking and uptime alerts (T29.4)
1. **Uptime:** create a free monitor (UptimeRobot, Better Stack or similar) on `https://app.yourcompany.in/api/health` every minute, alerting your phone and email. Add a second monitor on `.../api/health?deep=1` with the header `Authorization: Bearer <CRON_SECRET>`, so you are also told when the scheduler stops or a job keeps failing.
2. **Errors:** set `ERROR_WEBHOOK_URL`. For fuller tracking (stack traces, releases) add Sentry: `npx @sentry/wizard@latest -i nextjs`. Review its settings so it does not send personal data (turn off request bodies and user details); the privacy policy should name it.
3. **Check:** deliberately stop the database or scheduler in a test environment and confirm an alert reaches you.

### 6. Scheduler (T29.5)
**Set up for app.banyanroot.in (13 Dec 2026):** `CRON_SECRET` is a sensitive variable in Vercel (Production). A free cron-job.org job calls `https://app.banyanroot.in/api/cron` every minute with the header `Authorization: Bearer <CRON_SECRET>`. If you change the secret in Vercel, change it in cron-job.org too, and redeploy. The Vercel plan limits crons to once a day on the free plan; on Pro you can use `vercel.json` crons instead (Vercel sends the same header itself). Without this job nothing automatic happens: no compliance alerts, interview or invoice reminders, or queued email and WhatsApp.

Pick one: a scheduler calling `curl -fsS -H "Authorization: Bearer $CRON_SECRET" https://app.yourcompany.in/api/cron` every minute (Vercel Cron, cron-job.org, or the server's cron), or `npm run worker` as a service on your own server. **Check:** `/app/settings` shows the jobs with recent run times; `?deep=1` is green.

### 7. Load check (T29.6)
On a **local copy** of the database (never the live one): `npm run load:check`. It prints a time per screen and exits non-zero if any is over its budget (search 0.8 s, analytics 2.5 s, lists 0.5 to 0.8 s). If one is slow, send the output to the developer with the number of rows. Then repeat on the production-sized host with `-- --remote-ok` against a throw-away database branch (Neon branches make this cheap) to see real network and hardware numbers.

### 8. Final security pass before the first client (T29.7)
- [ ] Run `npm test` (includes the route guard test) and `npm audit` (read the high and critical ones).
- [ ] Sign in as two consultants assigned to different clients, and as a client user: confirm none can open another's client, employee, invoice, resume or file by pasting its URL.
- [ ] Open a shared link, an invoice link and a report link after revoking or expiring them: all say "not available".
- [ ] `DEMO_MODE` and `ALLOW_SIGNUP` are off, the demo password is not guessable, and no `.env` file is in the repository.
- [ ] A fresh admin signs in through the invite link only.
- [ ] Policy and terms pages have your company details filled in.

## Live setup record (app.banyanroot.in)
What is switched on in production and where it is kept. No secret values are written here.

| Thing | State | Where |
|---|---|---|
| Hosting | Vercel project `ccms-1-1-8ipu`, auto-deploys from GitHub branch `claude/optimistic-babbage-kaixzv` | Vercel |
| Database | Neon Postgres (live). Migrations are applied by hand before pushing code that needs them | Neon |
| Email | Resend, domain `banyanroot.in` verified (Tokyo region, DNS at GoDaddy). `EMAIL_PROVIDER=resend`, `EMAIL_FROM=Banyanroot <no-reply@banyanroot.in>`, `RESEND_API_KEY` (sending access) | Vercel env |
| Error alerts | `ERROR_WEBHOOK_URL` is a Discord webhook posting to `#alerts`. Check it any time with **Send test alert** on `/owner` | Vercel env, Discord |
| Scheduler | cron-job.org every minute calling `/api/cron` with `CRON_SECRET` (see step 6) | cron-job.org, Vercel env |
| Owner console | `/owner`: add a customer (the first admin is emailed an invitation and the link is also shown once), pause, change plan, record payments, Razorpay auto-debit, delete a customer nobody has used | App |
| Old Vercel project | `ccms-1-1` deleted; only `ccms-1-1-8ipu` remains | Vercel |

Still to do before real customers: upgrade Vercel to Pro and Neon to a paid plan, confirm Neon backup retention, test Razorpay auto-debit with real keys, and merge the live branch into one main branch.
