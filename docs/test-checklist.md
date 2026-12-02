# Feature test checklist

Walk through each feature and tick it off. Each step says what to do and what you should see. If something does not match, note the step number and tell me.

**Demo logins.** On the sign-in page, click **Explore as Admin / Consultant / Client** (no password). Or type the email with password `demo12345` (local only; a hosted copy uses `DEMO_PASSWORD`). Run `npm run demo:reset` or use "Reset demo data" in the top banner to start fresh:

| Login | Role | Should see |
|---|---|---|
| `admin@demo.test` | Admin | Everything, including Settings |
| `consultant@demo.test` | Consultant | Only Acme Textiles (the one client assigned) |
| `client@demo.test` | Client user | Only the client portal for Acme Textiles |

**Reminder jobs.** Alerts and reminders appear only after the scheduler has run. On your computer run `npm run jobs:run -- --force`. On a hosted copy, something has to call `/api/cron` (see `roadmap-and-decisions.md`). WhatsApp messages are printed, not sent, until Meta is set up.

**Not testable yet:** real WhatsApp or email sending, Razorpay or UPI payment links, resume upload, analytics monthly report, time-tracking timers.

---

## 1. Sign in and roles
- [ ] Wrong password shows "Email or password is incorrect" and keeps your email in the box.
- [ ] Admin login lands on the Dashboard; the top bar has a Settings icon.
- [ ] Consultant login has no Settings icon; opening `/app/settings` sends you back to the Dashboard.
- [ ] Client login lands on the portal and cannot open `/app/clients` (sent back to the portal).
- [ ] Sign up with a new email creates a new consultancy with no clients (local only). On a hosted copy `/signup` says "By invitation only".
- [ ] The sign-in page shows the three "Explore as" buttons and each lands in the right place. Every page of the demo shows the blue "Demo account" banner; only the admin sees "Reset demo data".
- [ ] After "Reset demo data" you stay signed in as admin and the dashboard shows fresh data.

## 2. Dashboard (admin)
- [ ] Four numbers at the top: overdue tasks, due in 14 days, awaiting client, open requisitions.
- [ ] Filter chips All / Overdue / On track change the client list.
- [ ] Opening a client card shows an on-time bar and its next tasks; "Open client" goes to the client.
- [ ] The 14-day board shows today with a blue outline. If nothing is due it names the next deadline.
- [ ] Hovering a chart bar or line point shows a tooltip; "View as table" lists the same numbers.

## 3. Clients
- [ ] Add a client with PF, ESI, PT and TAN numbers filled in (state Karnataka). Its page lists filing tasks for those.
- [ ] A client with no registrations gets no compliance tasks.
- [ ] "Refresh calendar" adds nothing new the second time (no duplicates).
- [ ] Assign a second consultant; log in as them and the client appears.
- [ ] Invite a client user from the client page (see T1), accept the link, and sign in as them.
- [ ] Feature overrides: switch "Number and email masking" Off for one client; the badge says "Client override". "Use default" removes it.

## 4. Tasks
- [ ] Tasks are listed earliest first, overdue in red with a ✕ and "Overdue Nd".
- [ ] "Mark done" removes it from Pending and shows it under "Show completed".

## 5. Requisitions and profiles
- [ ] Create a requisition (2 openings). It appears in the list.
- [ ] Submit a profile with a phone number. It shows as Submitted.
- [ ] Submit another with the same phone written differently (`+91 98450-12345`): blocked as a duplicate.
- [ ] Same phone on a different requisition for the same client: allowed, with a warning.
- [ ] Move a profile Shortlisted, then Interview scheduled with a date, then Offered, then Joined. You cannot skip a step.
- [ ] When 2 profiles are Joined, the requisition closes by itself.

## 6. Job description protection
- [ ] Add a JD containing a phone number and an email. Both appear masked (`98XXXXXX01`).
- [ ] Edit the masked text, choose an expiry, "Approve and create link".
- [ ] Open the link in a private window (not signed in): the JD shows with your name stamped across it, and no phone or email.
- [ ] The view count on the requisition goes up. "Revoke" makes the link show "not found".
- [ ] Switch "JD watermark" Off for a client: the stamp disappears. Masking can stay on independently.

## 7. Client portal
- [ ] As the client: raise a requisition. The consultant's inbox gets "New requisition".
- [ ] Shortlist a profile with a comment. The consultant sees the stage change and comment.
- [ ] "Request interview" and "Reject" both work. Offered and Joined are not offered to the client.
- [ ] Switch "Client portal" Off for that client (as admin): the client sees "Portal unavailable".

## 8. Invoices
- [ ] In Settings, set your business state and GSTIN.
- [ ] Invoice a client in the same state: CGST 9% plus SGST 9%. A client in another state: IGST 18%.
- [ ] The number looks like `INV/2026-27/0001` and the next one counts up.
- [ ] "Mark as sent", then record a part payment (status Partially paid), then the rest (Paid). You cannot pay more than the balance.

## 9. Settings
- [ ] Switch a feature Off at account level: its menu item disappears (for example Invoicing). Data is still there when you switch it back On.
- [ ] The change log lists who switched what and when.
- [ ] The Automation card says "Running" after the jobs have run, and "Not running" if they have not for 10 minutes.

## 10. Inbox and reminders
- [ ] After running the jobs, the consultant's inbox shows overdue and due-soon alerts with a count on the bell.
- [ ] "Mark all read" clears the count.
- [ ] Save a WhatsApp number in the inbox (`98765 43210`); a bad number is rejected.
- [ ] Run the jobs twice: no duplicate alerts.
- [ ] Switch "WhatsApp reminders" Off for a client, run the jobs: nothing is printed for that client.

## 11. Access control (try to break it)
- [ ] As the consultant, paste the URL of a client they are not assigned to: "not found".
- [ ] As the client, paste a URL from another client's requisition: "not found".
- [ ] As a client, open an `/app/...` address: sent to the portal.

## T1. Team, roles and invites
Apply the new migration first (`npm run db:deploy`), then sign in as admin. Invitation links are shown on screen once; email delivery arrives with T3, so copy the link yourself. Use a private window to open a link as the invited person.

**Team page (T1.1)**
- [ ] Admin sees a **Team** tab; Consultant and Client logins do not. A consultant who opens `/app/team` is sent back to the Dashboard.
- [ ] The page lists Staff (role, last sign-in), Client users (company, last sign-in), Pending invitations, and a "Team seats x / y" badge.
- [ ] The "Who can do what" table matches what you can actually do as each role.

**Invite a consultant (T1.2)**
- [ ] Enter a name and email, role Consultant, "Create invitation link". A link appears with a Copy button.
- [ ] The invitation shows under Pending invitations.
- [ ] Open the link in a private window: it says who invited you, your sign-in email, and asks for a name and password. Mismatched passwords are rejected; under 8 characters is rejected.
- [ ] After choosing a password you land on the Dashboard as a consultant with no clients assigned.
- [ ] Opening the same link again says "already used". The Team page shows their last sign-in.
- [ ] Inviting an email that already has an account is refused.
- [ ] "New link" on a pending invitation shows a fresh link; the old link now says it is no longer valid.
- [ ] "Revoke" removes it from the list; its link says "cancelled".

**Invite a client user (T1.3)**
- [ ] Role Client user needs a company. After accepting, they land on the portal and see only that company.
- [ ] The same invite form works on a client's own page (company already chosen) and lists who is waiting to accept.

**Assign clients (T1.4)**
- [ ] On the Team page, assign a client to the new consultant; log in as them and the client appears.
- [ ] Remove the client with the ✕ on their row; the client disappears for them. The client page has a Remove button too.
- [ ] Admins show "Sees every client" and cannot be assigned.

**Roles enforced (T1.5)**
- [ ] As a consultant, open the download address of a resume on a client you are not assigned to (`/api/resume/<profile id>`): "Not found". On an assigned client it downloads.
- [ ] As a consultant, add-client, assign and settings addresses send you back to the Dashboard.

**Deactivate and reactivate (T1.6)**
- [ ] Deactivate a consultant who is signed in elsewhere: their next click sends them to the sign-in page, and signing in again says "Email or password is incorrect".
- [ ] Their tasks and history are still there. "Reactivate" lets them sign in again.
- [ ] You cannot deactivate yourself (no button on your own row).

**Plan limits (T1.7)**
- [ ] On Starter (1 team member) inviting a second staff member says "Your plan allows 1 team member." Client users are not limited.
- [ ] Open invitations count toward the limit; revoking one frees the seat.

**First real admin (T1.8)**
- [ ] With sign-up closed, `npm run admin:create -- --consultancy "Test HR" --name "Test Admin" --email you@example.com` prints a link. Opening it creates the admin and lands on an empty Dashboard. (Run against a spare database or delete the test consultancy after.)
