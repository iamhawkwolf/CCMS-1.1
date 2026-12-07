# Notifications setup (T25)

How messages leave the system, what you must set up with your own accounts, and what the screens do.

## What is built

- **One queue for everything.** Every email, WhatsApp message and in-app notice goes into the `Notification` table and a job sends it. A failure retries with growing gaps (up to 5 tries) and then shows as *failed*.
- **Preferences are enforced when sending.** Each person (staff or client user) can switch email, WhatsApp and the in-app bell off, set quiet hours (Indian time) and mute reminder types. Email and WhatsApp wait until quiet hours end; a switched-off channel or muted type is recorded as *skipped* with the reason. Staff set theirs at **Inbox > Preferences**; client users at **Notifications** in the portal.
- **Opt-outs.** WhatsApp: a reply of STOP stops all WhatsApp to that number (already built). Email: emails to client users and to people who are not users carry an *unsubscribe* link in the footer. Opening it shows a button; pressing it records the address and no notification email goes there again. Consultancy staff do not get the link (they use their preferences). An admin can see and undo unsubscribes at **Inbox > Delivery**.
- **Delivery screen (admins).** **Inbox > Delivery** shows the last 7 days (sent, waiting, failed, skipped), every failed or stuck message with the reason in plain words and what to do, **Retry now** and **Retry all failed**.
- **Inbox.** Filter by kind (deadlines, hiring, billing, people, other), unread only, mark all read, and **Older** for paging.

## What you must do (needs your own accounts)

1. **Email provider (Resend).** Create a Resend account, verify your sending domain (SPF/DKIM records at your DNS host), create an API key. Set `EMAIL_PROVIDER=resend`, `RESEND_API_KEY`, `EMAIL_FROM`. Optional bounce reports: add the webhook `<APP_URL>/api/email/webhook` in Resend and set `RESEND_WEBHOOK_SECRET`.
2. **`APP_URL`** must be the public address (https). Links in emails, WhatsApp messages, monthly reports and the unsubscribe link are built from it.
3. **`SESSION_SECRET`** (16+ characters). It also signs the unsubscribe links; changing it invalidates links in old emails.
4. **WhatsApp Cloud API (Meta).**
   1. Create a Meta Business account and a WhatsApp Business app; add and verify the sending number.
   2. Create a permanent System User token. Set `WHATSAPP_PROVIDER=cloud`, `WHATSAPP_TOKEN`, `WHATSAPP_PHONE_NUMBER_ID`, `WHATSAPP_APP_SECRET`, `WHATSAPP_VERIFY_TOKEN` (any string you invent).
   3. Run `npm run templates:print`. It prints every template with its name, category and body. In WhatsApp Manager > Message templates, create each one with exactly that name, language and body. Approval takes minutes to a day.
   4. Webhook: callback URL `<APP_URL>/api/whatsapp/webhook`, the same verify token, subscribe to *messages*. This brings delivery receipts and STOP replies.
5. **Re-submit two templates.** `compliance_alert` and `monthly_report` had their wording changed in this milestone (Meta rejects a body that starts or ends with a variable). If you had already submitted older versions, submit these again. `monthly_report` is new in M5.
6. **Run the worker.** The job runner must be called regularly (see `docs/roadmap-and-decisions.md`, jobs). Messages only leave when it runs.

## Behaviour to know

- Demo consultancies never send real email or WhatsApp.
- WhatsApp goes out only 9 am to 8 pm IST, whatever the quiet hours.
- A message to someone who is not a user (a candidate, a report recipient) cannot have preferences; only an opt-out stops it.
- Turning in-app off stops new notices being stored for that person; transactional emails you trigger yourself (invoices, password resets) are not part of this queue.
- Unsubscribe is by address across the whole system, not per consultancy.
