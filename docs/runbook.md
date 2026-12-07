# Runbook (T29.8)

For the person looking after the live system. Short steps, in the order you will need them. Keys and passwords are never pasted into chat, tickets or email.

## Is it up?
1. `https://<your-domain>/api/health` should say `{"status":"ok"}`. 503 `down` means the database is not answering.
2. With the secret: `curl -s -H "Authorization: Bearer $CRON_SECRET" "https://<your-domain>/api/health?deep=1"`. It names what is wrong: `jobs` (the scheduler stopped or a job is failing), `failedMigrations`, `settings`.
3. Settings page in the app (admin) shows each job's last run. A job that failed shows its error.

## The scheduler stopped
Cause: the cron caller or worker is down, or `CRON_SECRET` changed. Fix: check the scheduler's log; run `curl -fsS -H "Authorization: Bearer $CRON_SECRET" https://<your-domain>/api/cron` by hand and read the answer. 401 = wrong secret, 503 = secret not set on the server. Waiting messages go out as soon as it runs again; nothing is lost.

## Messages are not going out
Admin > Inbox > Delivery lists what failed and why in plain words, with **Retry**. If email or WhatsApp is "not connected", set the keys (`docs/notifications-setup.md`). If a provider is down, it retries by itself for up to 5 tries; use Retry afterwards.

## Deploying a change
1. Back up first (see below) if the release has a migration.
2. `npm run db:deploy` (applies new migrations), then deploy the code. Order matters: migrations first, code second. Never run `db:reset` or `demo:reset` against a live database.
3. `npm run env:check`, then open `/api/health?deep=1`.
4. If the release is bad: redeploy the previous version. Migrations are additive, so the old code keeps working with the new tables. If a migration itself failed halfway, `failedMigrations` is above 0: stop and restore (below) rather than editing the database by hand.

## Restore from backup
Practise this on a spare database first (see `docs/production-checklist.md`, step 4).
1. Stop or pause the scheduler so no messages go out against old data.
2. Pick the backup: Neon's point-in-time restore to just before the problem (creates a branch or restores in place, per its console), or your nightly dump.
3. Dump restore into an **empty** database: `pg_restore --no-owner --clean --if-exists --dbname "$TARGET_URL" backup.dump`.
4. Restore files from the off-site copy to the same keys (`rclone sync <remote>:<bucket> <UPLOAD_DIR>`, or re-upload to Blob).
5. Point `DATABASE_URL` at the restored database with the **same** `ENCRYPTION_KEY` and `SESSION_SECRET`, run `npm run db:deploy` (applies any newer migrations), start the app.
6. Check health, sign in, open a client, a resume, an employee's masked ID. Resume the scheduler. Note what time the data goes back to, and tell users what they must re-enter.

## Reset a user's access
- **Forgot password:** they use "Forgot password" on the sign-in page (limited to 3 requests an hour). An admin cannot see passwords.
- **A user must be locked out now:** Team > deactivate. Their sessions stop working. To also invalidate sessions without deactivating, have them change their password (this signs out every device).
- **Lost the only admin:** run `npm run admin:create` against the live database from a trusted machine for a new admin invite link. (Same consultancy name makes a *new* consultancy; to add an admin to an existing one, have another admin invite them. If there is no admin left, ask the developer to issue an invite directly.)
- **A client user left:** deactivate them under the client's users; they cannot sign in.

## Rotate secrets
| Secret | Effect of changing | How |
|---|---|---|
| `SESSION_SECRET` | everyone is signed out; unsubscribe links in old emails stop working | set the new value, restart |
| `CRON_SECRET` | scheduler and deep health monitor must use the new one | change on the server, then in the scheduler and monitor |
| `ENCRYPTION_KEY` | **stored PAN, Aadhaar, bank numbers and document-link tokens become unreadable** | do not change casually. To rotate, decrypt with the old key and re-encrypt with the new in one script before switching; keep the old key until done |
| Resend, WhatsApp, Razorpay keys | that channel fails until updated | create the new key at the provider, update the server, delete the old key |
| `DATABASE_URL` password | the app cannot connect until updated | change at the provider, update the server immediately |
If a key may have leaked: rotate it at once, then read the access log (Settings > Privacy and data) for anything unusual.

## A person asks for their data or erasure
Settings > Privacy and data > Erase or export. Download the export for access requests; erase for deletion requests. A log entry stays. Tell the person within the period your privacy policy promises.

## Contacts to fill in
Developer: ____  Host support: ____  Domain registrar login: ____ (password manager)  Email provider: ____  Meta Business admin: ____
