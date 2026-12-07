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

## T2. Account setup and branding
Apply the new migration first (`npm run db:deploy`), then `npm run demo:reset` so the demo has business details. Logo and signature uploads need file storage: the local `uploads/` folder on your computer, or the Vercel Blob store on a hosted copy.

**Consultancy profile (T2.1)**
- [ ] As admin, Settings shows a "Consultancy profile" card with an "Edit profile and logo" button. A consultant who opens `/app/settings/account` is sent back to the Dashboard.
- [ ] The page has Business details, "Where clients pay you" and Brand colour sections, and one Save button.
- [ ] A GSTIN like `123` is refused with a plain message beside the field, and everything else you typed is still in the boxes.
- [ ] GSTIN `29ABCDE1234F1Z5` with state Maharashtra is refused ("Maharashtra is 27"). With Karnataka it saves.
- [ ] A PAN that is not the one inside the GSTIN (`ZZZZZ9999Z`) is refused.
- [ ] Lowercase GSTIN, PAN and IFSC are saved in capitals.
- [ ] An account number without an IFSC (or the other way round) is refused. UPI `nobank` is refused; `acme@okhdfc` is accepted.
- [ ] After Save, "Saved" appears and the Settings summary shows the new state and GSTIN.

**Logo (T2.2)**
- [ ] Upload a PNG: it shows in the preview. Replace it with a JPEG: the preview changes at once.
- [ ] A text file renamed to `logo.png` is refused ("must be a PNG, JPEG or WebP"). An SVG is refused. A file over 1 MB is refused.
- [ ] The logo appears on an invoice page (top left of "From"), at the top of a JD share link opened in a private window, and in the client portal header.
- [ ] "Remove logo" goes back to the Banyanroot mark everywhere.
- [ ] `/api/logo/<consultancy id>` shows the image without signing in; after removing it, the address says "Not found".

**Invoice details (T2.2)**
- [ ] An invoice shows the address, GSTIN, PAN, contact line and a "Pay to" block with bank and UPI, as saved. With no bank or UPI saved, there is no "Pay to" block.

**Brand colour (T2.3)**
- [ ] Set `#1463c8`: a thin coloured rule appears on the share link and across the top of the client portal. The app's own screens stay the standard palette.
- [ ] `blue` or `#12` is refused. Clearing the field removes the rule.

**First-run checklist (T2.4)**
- [ ] A brand-new account (use `npm run admin:create`, or sign up locally) shows "Finish setting up" on the Dashboard with 0 of 5 and a progress bar.
- [ ] Each step links to where you do it. Saving GSTIN, state and address ticks the first; uploading a logo ticks the second; bank or UPI the third; adding a client the fourth; inviting a teammate (a pending invitation counts) the fifth.
- [ ] "Hide for now" removes it from the Dashboard. The same list still shows on the Consultancy profile page.
- [ ] When all five are done, the card disappears by itself. Consultants never see it.
- [ ] On the demo account it shows "4 of 5" (no logo) until you upload one.

**Plan on the account (T2.5)**
- [ ] Settings shows your plan, price, clients and team used against the limits, and a list of every module with "Included" or the plan that unlocks it (for example Time tracking: Growth plan).

**My profile (T2.6)**
- [ ] The round avatar in the top bar opens "My profile" for admin and consultant.
- [ ] Change your name: the top bar and Dashboard greeting update. A one-letter name is refused.
- [ ] Save `98765 43210`: it is accepted and also shows in the Inbox WhatsApp box. `12345` is refused. A blank number is accepted and turns WhatsApp alerts off.
- [ ] Upload a signature (PNG, up to 512 KB): it shows on a white box. Replace and Remove work. A wrong file type is refused.
- [ ] `/api/signature/<your id>` works for you; for a consultant opening another person's id, "Not found"; an admin can open anyone's in their own consultancy; signed out, "Not found".
- [ ] Change password: wrong current password is refused; a new one under 8 characters is refused; mismatched confirmation is refused; a correct change works and the next sign-in needs the new password.
- [ ] On the demo account the password form says it cannot be changed.

**Done when:** a new account is set up from the checklist and its logo and details appear on an invoice and a share link.

## T3. Sign-in security and email
Apply the new migration first (`npm run db:deploy`). With `EMAIL_PROVIDER=console` nothing is really sent: the server log shows one line per email, and Settings, Email lists each as "logged". To see real mail, set `EMAIL_PROVIDER=resend`, `RESEND_API_KEY`, `EMAIL_FROM` and `APP_URL` (see `.env.example`) and use a real inbox you own. Demo accounts and `.test` / `.example` addresses are never sent to, by design.

**Email setup (T3.1)**
- [ ] Settings, Email shows "Console only" with the console provider, and "Not set up" if you choose `resend` without a key (naming what is missing).
- [ ] "Send a test email to <you>" on a real account with Resend set up lands in your inbox, with your consultancy's name as sender and your logo. The row appears under the card as "sent".
- [ ] On the demo account the same button says nothing is ever emailed, and the row says "demo".
- [ ] With a wrong API key the button reports a failure with the provider's reason, and the row is red "failed".
- [ ] (With the webhook set up) sending to an address that bounces turns its row "bounced"; a second send to it says it will not be sent again ("suppressed").

**Branded emails (T3.5)**
- [ ] The test email, an invitation and a reset email each show your logo (or your name if none), your accent colour on the top rule and button, a plain-text alternative, and "Sent on behalf of <consultancy> through Banyanroot".
- [ ] A consultancy named `A <b>&</b> Co` shows as text, not as markup.

**Invitations by email (T3.1, T3.5)**
- [ ] Creating an invitation on the Team page also emails the link; the box under the form says "Email sent." (or says why not) and still shows the link once.
- [ ] "New link" on a pending invitation emails the new link; the old one stops working.
- [ ] If `APP_URL` is not set on a hosted copy, the box says "Not emailed: set APP_URL", and the invitation link on screen still works.

**Forgot password (T3.2)**
- [ ] The sign-in page has "Forgot your password?". Enter your email: the page says "If <email> has an account, we have emailed a link". It says exactly the same for an email with no account.
- [ ] The email arrives within a minute. The link opens "Choose a new password" with your name. A short or very common password (for example `password123`) is refused; mismatched passwords are refused.
- [ ] After saving you land on sign-in with "Your password was changed". The old password no longer works; the new one does. You also get a "Your password was changed" email.
- [ ] Opening the same link again says "already used". Asking twice makes the first link say "already used" and only the newest work.
- [ ] A link older than an hour says "expired" and offers "Get a new link".
- [ ] A deactivated user and the demo accounts get no email (the page still answers the same).
- [ ] The reset link opens with no Referer sent onward (view the page source: `referrer` is `no-referrer`).

**Rate limits (T3.3)**
- [ ] Ten wrong passwords for one email: the tenth says "Too many attempts. Try again in 15 minutes." Even the right password is refused during the lock. The same message appears for an email that has no account.
- [ ] After 15 minutes (or after a successful password reset) signing in works again.
- [ ] A successful sign-in clears the failure count: nine wrong tries, then a right one, then nine wrong again is not locked.
- [ ] "Forgot password" four times in an hour for one email: the fourth says "Too many attempts".
- [ ] On My profile, five wrong "current password" tries lock the Change password form for 15 minutes.

**Sign out other sessions (T3.4)**
- [ ] Sign in on two browsers. In one, change your password: that browser stays signed in; the other is sent to sign-in on its next click.
- [ ] "Sign out other devices" on My profile does the same without changing the password. On the demo account the button does nothing (shared login).
- [ ] Resetting a password by email signs out every browser, including one that was open.
- [ ] Sessions that were already open before this update keep working until a password change or reset.

**Demo and reminders (T3.6)**
- [ ] Nothing is emailed from the demo consultancy: after "Reset demo data" the Email card on Settings shows no real sends.
- [ ] The Automation card on Settings lists a "cleanup" job that runs once a day.

**Done when:** a user who forgot their password gets back in by email, and ten wrong tries in a row are blocked.

## T4. Document templates and the PDF engine
Apply the new migration first (`npm run db:deploy`), then `npm run demo:reset` so the demo has the starter templates. PDFs are stored like resumes: the local `uploads/` folder on your computer, or the Vercel Blob store on a hosted copy. Sign in as admin unless a step says otherwise. For the best check, upload a PNG logo (Settings, Consultancy profile) and a signature (My profile) first. The starter wordings are examples, not legal advice.

**Template library (T4.2)**
- [ ] The top bar has a **Documents** tab for admin and consultant, with Documents and Templates sub-tabs.
- [ ] On a new account Templates is empty; "Add the starter set" adds six: offer letter, appointment letter, experience certificate, relieving letter, warning letter, salary revision letter. Pressing it again adds nothing ("You already have every starter template").
- [ ] The demo account already has the six.
- [ ] A consultant sees the list and can open a template, but has no "Add", "New template" or "Archive" buttons and the editor is read-only ("Only an admin can change templates").
- [ ] "New template": name, kind, "start from the starter wording". A second template with the same name is refused.

**Editor and preview (T4.1)**
- [ ] Open the offer letter. The right side shows a preview with sample data: `₹12,00,000`, a date written as `04 January 2027`, a table of terms, and a note where the signature goes.
- [ ] "Insert a field" adds `{{field}}` at the cursor. Type your own field, for example `{{candidate.noticeBuyout}}`: it is accepted and appears as a plain text box later.
- [ ] Break the syntax on purpose: delete a `{{/if}}`, or write `{{offer.ctc | shout}}`. A red list names the line and the problem, the preview is replaced by a message, and "Save" is disabled.
- [ ] `{{offer.ctc | words}}` shows the amount in Indian words ("Rupees Twelve Lakh Only"). Empty an optional field (department) in the preview data: its table row disappears.
- [ ] "Open as PDF" opens a real PDF in a new tab with your logo, name, address and contact line, a coloured rule in your brand colour, the heading, the body and "Page 1 of 1" in the footer.
- [ ] Add `+++` between two paragraphs: the PDF has two pages. A very long letter flows onto more pages with a small running header and correct "Page n of m".

**Versions (T4.4)**
- [ ] Change a sentence and "Save as new version": "Saved as version 2". Saving again without changes says "No changes to save".
- [ ] The Versions list shows 1 and 2 with dates and your note; click version 1: its text and preview show below, with "Restore this version".
- [ ] "Restore this version" creates version 3 with the old text; version 1 and 2 are unchanged.
- [ ] Archive a template: it leaves the list (and the "Make a letter" picker) but stays under "Show archived templates"; letters already made from it still open.

**Making a letter (T4.3)**
- [ ] Documents, "Make a letter": choose a template and a client, Continue. The form asks only for things the app does not know (candidate name, designation, pay, dates). The letter date is pre-filled with today. A note says your letterhead, signer, the client's details and today's date are filled in.
- [ ] Submit with a required box empty, a bad amount (`lots`) or a date written `04/01/2027`: each box shows its own message and nothing is made; what you typed stays.
- [ ] A correct submission lands on the document page with the PDF shown in the page. It has your letterhead and logo, the client's name, the amount as `₹12,00,000` with the words, your name under "Yours sincerely" with your signature image above it, and a footer.
- [ ] "Download PDF" saves it with a sensible name (for example `Offer of Employment - Zenith Logistics.pdf`).
- [ ] Type a Hindi name (for example प्रिया) in a text box: the letter prints `?` for those letters and a red note explains. Upload a WebP logo: the letter is made without it and a note says to use PNG or JPEG.
- [ ] A name like `**Priya** | Nair` or a reason that starts a line with `- ` or `# ` prints exactly as typed (no bold, bullet or heading).
- [ ] A consultant can make letters only for clients assigned to them; picking another client by editing the address gives "That client was not found". The consultant's own name and signature are used, not the admin's.

**Documents list and the version a letter used (T4.4)**
- [ ] The Documents list shows title, client, template and version, date, who made it, and whether it has live links. The client chips filter it.
- [ ] Edit the template (new version), then make another letter: the new one says the new version; the older letter still says the old one and still looks as it did.
- [ ] "Values used" on a document lists what was typed.

**Links that expire (T4.5)**
- [ ] "Make a link" (1, 7 or 30 days) shows the address once, with Copy. Open it in a private window (not signed in): the PDF opens. The document page then shows "1 open" and the time.
- [ ] "Withdraw" makes the link say "This link is not available". A link made for 1 day also stops working after a day (change the clock, or wait).
- [ ] The PDF address `/api/documents/<id>` opens only when signed in as staff who can see that client: signed out, a consultant not assigned to the client, and a client portal user all get "Not found".
- [ ] A wrong or made-up link address says "This link is not available".

**Done when:** an offer letter is generated as a branded PDF from a template and opened through an expiring link.

## T5. Requisition depth
Apply the new migration first (`npm run db:deploy`), then `npm run demo:reset` so the demo has requisitions with details, a recruiter on each, one on hold and one past its deadline. Sign in as admin unless a step says otherwise. Alerts appear only after the jobs have run: `npm run jobs:run -- --force`.

**Logging a call (T5.1, T5.2, T5.3)**
- [ ] Requisitions, "New requisition". The form asks for client, recruiter, role, openings, how it came in (phone call, WhatsApp, email, other), priority, location, deadline, experience from and to, budget from and to, longest notice period, key skills and notes.
- [ ] Choose a client: the Recruiter list shows only people assigned to that client. Switch client and the list changes. "Not assigned yet" is allowed.
- [ ] As the consultant (`consultant@demo.test`), you are pre-selected as recruiter for your own clients. The client list has only Acme Textiles and Greenfield Foods.
- [ ] Log "Test Accountant" as a **Phone call** for Acme, 2 openings, High priority, Bengaluru, 3 to 6 years, budget 600000 to 900000, notice 30, skills `Tally, GST, tally`, a deadline 5 days away, a note. Save: you land on the requisition. The Requirement card shows every detail, the skills as chips (Tally appears once), "Came in by: Phone call", and the recruiter.
- [ ] Try bad input, each refused with a message and nothing created: role left empty, experience 7 to 3, budget 900000 to 600000, openings 0, a notice period of `abc`.
- [ ] As admin, open the requisition's Manage card. The Recruiter list has only people assigned to Acme (Santhosh and Meera); Karan, who has Zenith and Bluewave only, is not offered. Changing the form by hand cannot get round it: the save says they are not assigned to the client.
- [ ] The recruiter you assigned (if not yourself) has "Assigned to you: Test Accountant" in their inbox.
- [ ] A client user raising a requisition in the portal still works; it appears in the list with the source "Client portal", and its timeline starts with "Requisition logged (client portal)".

**Editing and the timeline (T5.2, T5.5)**
- [ ] On the requisition, "Edit details": change the deadline and priority and Save. A notice says "Saved: deadline, priority." Saving again without changes says "Nothing was changed."
- [ ] The Activity card lists, newest first, with who and when (India time): "Changed deadline, priority", "Assigned to ...", "Requisition logged (phone call)".
- [ ] Submit a profile, then move it Shortlisted, Interview scheduled with a date. Each step appears in Activity as "Name: Submitted to Shortlisted" with the comment you typed and who did it.
- [ ] As the client (`client@demo.test`), shortlist a Submitted profile with a comment. Back as staff, Activity shows it with the client's name and "(client)".
- [ ] A requisition for a client you are not assigned to cannot be opened (consultant pastes another client's requisition address): "not found".

**Hold, cancel, reopen, duplicate (T5.4)**
- [ ] The Manage card offers "Put on hold" and "Cancel requisition", each with a Reason box that must be filled in. An empty or two-letter reason is refused.
- [ ] Put it on hold with a reason: the status badge says On hold, a note at the top shows the reason and date, Activity says "Put on hold" with the reason, and the Submit a profile card is switched off with a message. Trying to submit a profile by other means says the requisition is on hold.
- [ ] "Reopen" (shown while on hold) with a reason: Open again; Activity says "Resumed". Cancel it with a reason: status Cancelled, the age badge changes to "Took N days"; the list's Age column stops counting.
- [ ] Reopen a cancelled requisition: it is Open again and the cancelled date is gone.
- [ ] Join enough candidates to fill every opening: it closes by itself, Activity says "Filled: every opening has a joined candidate". "Reopen" then brings it back to Open.
- [ ] "Duplicate": a new Open requisition with the same details and recruiter, a note that it was copied, no candidates and no deadline. Its Activity starts "Created as a copy of ...", and the original's says "Copied to a new requisition".
- [ ] The recruiter of a requisition gets "... was put on hold" (or cancelled or reopened) in their inbox when someone else makes that change.

**The list: filters, sort, saved views (T5.6)**
- [ ] Requisitions opens on "Open and on hold". The table shows role, client, status, recruiter, profiles, awaiting client, deadline and age in days.
- [ ] Filter by client, then by status (Filled, Cancelled, Every status), then by recruiter (Me, Not assigned, a named person). Each shows the right rows, and the address bar holds the filter so a reload keeps it.
- [ ] Age filter: "30 to 59 days" shows the 42-day-old Senior Accountant and not the younger ones. "Under 15 days" shows Production Chemist and Payroll Specialist. Closed and cancelled ones never appear under an age filter.
- [ ] "Past deadline only" shows the overdue Payroll Executive (red "3d overdue") and nothing that is on hold, filled or cancelled.
- [ ] Sort by "Oldest first", "Deadline, soonest first" (requisitions without a deadline last), "Priority, urgent first" (Fleet Operations Manager first) and "Role A to Z".
- [ ] Set filters (for example Recruiter: Me, sort by deadline), give them a name under "Keep this filter as a view", Save view. A chip with that name appears; clicking it restores the filters. Saving the same name again replaces it; the × removes it.
- [ ] Views are per person: the admin does not see the consultant's saved views, and the consultant does not see the admin's.
- [ ] A consultant sees only requisitions of assigned clients, even with a client address typed in by hand. Switch "Requisition tracker" Off for one client: its requisitions disappear from the list and the dashboard.

**Ageing and deadline alerts (T5.7)**
- [ ] Run `npm run jobs:run -- --force`. The summary lists a "requisition-alerts" job.
- [ ] The recruiter of Payroll Executive (consultant, Meera) has "Payroll Executive: deadline 3 days overdue" in the inbox. The admin has it too (overdue goes to the admins as well).
- [ ] The recruiter of Senior Accountant (42 days old) has "Senior Accountant: open for 42 days"; the admin does not (the admin hears about ageing from 60 days).
- [ ] Run the jobs again: no new alerts and no duplicates (the summary says "duplicate").
- [ ] The On-hold Warehouse Supervisor, the filled QA Analyst and any cancelled requisition never alert.
- [ ] Give a requisition a deadline 3 days away and run the jobs: its recruiter is told "deadline in 3 days".
- [ ] A requisition with no recruiter alerts the admins instead.
- [ ] Alerts from the demo account are never emailed or messaged for real; on a real account they also arrive by email.

**Dashboard (T5.7)**
- [ ] The dashboard has a "Requisitions past their deadline" card listing the overdue ones (role, client, recruiter, "Overdue Nd") with a link to the filtered list. When none are overdue it says "None overdue". Hold a requisition and it leaves the card.
- [ ] A consultant's card counts only their own clients.

**Permissions**
- [ ] The Team page's permissions table has a row "Log, edit, assign, hold, cancel and copy requisitions": admin all clients, consultant assigned clients, client no.
- [ ] A client user cannot open any `/app/requisitions` address (sent to the portal). In the portal, a requisition that is on hold or cancelled shows that status on the card; the reason is not shown to the client.

**Done when:** a call from a client is logged as a requisition with all details, assigned to a recruiter, and shows its ageing and timeline.

## T6. Candidate database
Apply the new migration first (`npm run db:deploy`). It links every existing profile to a candidate record, so an account that already has profiles has a pool straight away. Then `npm run demo:reset` for the demo data. Sign in as admin unless a step says otherwise. The demo pool has 18 people: 14 who were submitted to requisitions, and 4 who are only in the pool (Kavitha Reddy, Manoj Gowda, Deepa Nambiar and a second "Arjun K Rao").

**One record per person (T6.1, T6.4)**
- [ ] A **Candidates** tab sits between Tasks and Requisitions for admin and consultant. A client login cannot open `/app/candidates` (it goes to the portal).
- [ ] The list shows name, contact, company and location, experience, expected CTC, skills and how many requisitions they were submitted to.
- [ ] Open **Rohit Verma**. History lists two submissions: Payroll Executive at Acme Textiles and Payroll Specialist at Greenfield Foods, each with stage, who submitted it and when. Admin and `consultant@demo.test` (assigned to both clients) see both.
- [ ] Sign in as `karan@demo.test` (password `demo12345`; assigned to Zenith and Bluewave only) and open Rohit Verma: History is empty and says "2 more submissions are at clients you are not assigned to". You can still see his details in the pool.
- [ ] Submit a profile on a requisition for a person who is already in the pool, typing the phone differently (for example `+91 98450-12345` for Priya Nair) and a new company: no second Priya appears in the pool; her record shows the new company and a second line under History.
- [ ] Submit a profile for someone brand new: they appear in the pool with "No consent record". The submit form now also asks for location and skills.
- [ ] The original resume link on a history row works only for clients you may see.

**Search (T6.2)**
- [ ] Type `priya` in the first box: Priya Nair. Type `98450` (a phone fragment) and `+91 98450 12345`: both find people by phone. Type an email fragment and a company name.
- [ ] Skills `tally` finds people whether it was typed `Tally` or `TALLY`. `tally, gst filing` finds only those with both (Kavitha Reddy and Deepa Nambiar).
- [ ] Location, experience from and to, expected CTC from and to each narrow the list. Combine three of them.
- [ ] The Consent filter (Recorded, Not recorded), the Do not submit filter (Leave them out, Only them) and each Sort option work. Sorting by expected CTC puts people with no figure last.
- [ ] "No candidate matches" appears with a Reset button when nothing fits, and says how many are in the pool.

**Tags, notes and saved searches (T6.3)**
- [ ] On a candidate, Tags: type `Payroll, Bengaluru Only`, Save: they show as `payroll` and `bengaluru-only`. Clicking a tag opens the list filtered by it.
- [ ] Add a note: it appears at the top of Notes with your name and the time (India time). Notes are shown newest first.
- [ ] Search for something (for example skills `tally`, location `Bengaluru`), give it a name under "Keep this search", Save. A chip appears; clicking it restores the search. The same name saved again replaces it; the × removes it.
- [ ] Saved searches are per person: another login does not see yours.

**Possible duplicates and merging (T6.5)**
- [ ] "Possible duplicates" lists **Arjun Rao** and **Arjun K Rao** together (same email address).
- [ ] "Keep this, merge the other in" on Arjun Rao: you land on his record, which now shows the other record's phone if his was empty, his skills combined, and a note saying a duplicate record was merged in. The duplicates page no longer lists them, and Arjun K Rao is gone from the pool.
- [ ] Add by hand a second record for someone already in the pool with a different phone but the same company and exact name: it appears on the duplicates page as "same name and company".
- [ ] Adding a candidate by hand whose phone or email is already in the pool takes you to the existing record, with a note, instead of creating a second one.
- [ ] Two records that already have a profile on the same requisition cannot be merged; the page says why and nothing changes.

**Suggest from pool (T6.6)**
- [ ] Open Senior Accountant (Acme). A "Suggest from pool" card lists Kavitha Reddy first with a high match and the reasons ("3 of 3 skills, same location ..."); Manoj Gowda appears lower with what is missing. Deepa Nambiar (do not submit) and people already on this requisition are not listed.
- [ ] "Submit to client" on Kavitha: she appears under Profiles as Submitted, the client sees her in the portal, her History shows the requisition, and she no longer appears in the suggestions.
- [ ] A requisition with no skills and no location says to add them. A requisition that is on hold or cancelled shows no Suggest card.

**Import from a CSV or Excel file (T6.7)**
Save this as `candidates.csv` (or paste it into Excel and save as `.xlsx`):
```
Name,Mobile,E-mail,Total Experience,Current CTC,Expected CTC,Notice Period,Location,Key Skills
Asha Pillai,9811100001,asha@mail.example,4 yrs,6 LPA,7.5 LPA,30 days,Bengaluru,"Tally, GST filing"
Binoy Thomas,9811100002,,6,"₹8,00,000",950000,2 months,Pune,Payroll
,9811100003,,3,,,,,
Chitra Rao,12345,,2,,,,,
Priya Nair,9845012345,,7,,,,,
Asha P,9811100001,,4,,,,,
Dev Kapoor,9811100004,dev@mail.example,5,,,Immediate,Chennai,Tally
```
- [ ] Import from a file, choose the file: the next page guesses every column (Name, Mobile as phone, E-mail, Total Experience, and so on) and shows the first rows. The banner says 3 would be added, 2 skipped as already in the pool and 2 could not be read.
- [ ] Change one column to "Do not import" and the choice is kept when you submit. Leave Name as "Do not import": the import is refused with "Choose which column holds the candidate's name."
- [ ] Press Import without ticking the consent box: refused with a message. Pick a method and date, tick the box, Import: "Import finished" shows 3 added, 2 already in the pool, 2 could not be read.
- [ ] The new people are in the pool, each with "Consent recorded" (the method and date you picked) and source "imported". Asha has skills Tally and GST filing, expects ₹7,50,000, and notice 30; Binoy's notice is 60 days (2 months); Dev's is 0 (immediate); their CTCs read correctly from "6 LPA" and "₹8,00,000".
- [ ] "Download the report of skipped rows" opens a CSV with the row numbers (4, 5, 6, 7), the reason for each (no name, phone too short, already in the pool, repeated in the file) and the original values.
- [ ] Priya Nair and the existing records were not changed by the import.
- [ ] Upload the same file again: every row is now "already in the pool", nothing is added.
- [ ] A `.xls` file, an empty file, a file with only a header row, or one over 2 MB is refused with a clear message.
- [ ] The Excel version of the same sheet imports exactly like the CSV. A phone number that Excel stored as `9811100001.0` is cleaned to `9811100001`. One that Excel has turned into `9.8111E+09` is rejected (its digits are gone) and appears in the report.

**Consent (T6.8)**
- [ ] On a candidate with no record, "Record consent": choose WhatsApp, a date (today or earlier) and a note, Save. The badge changes to "Consent recorded" and the card says how, when and who recorded it.
- [ ] A date in the future is refused. "Update the record" changes it.
- [ ] The Candidates list's Consent filter finds the ones still missing.

**Do not submit (T6.9)**
- [ ] On Deepa Nambiar a red banner shows the reason, who set it and when. In the list she has a red "Do not submit" badge.
- [ ] Submit a profile for Deepa from a requisition by typing her phone `98450 61003`: it is refused, naming the flag and reason. She is not offered under Suggest from pool.
- [ ] Mark someone else do-not-submit without a reason: refused. With a reason: flagged, and they cannot be added.
- [ ] "Allow submitting" removes the flag (a note records that, with your reason); they can be submitted again.
- [ ] Merging a flagged record into another leaves the merged record flagged.

**Permissions**
- [ ] The Team page's permissions table has a row for the candidate pool.
- [ ] A client user cannot reach `/api/candidates/import/<id>/report` (not found).

**Done when:** a candidate submitted to two clients shows one record with both histories, and a search finds them by skill.

## T7. Resume intake, finished
Apply the new migration first (`npm run db:deploy`). There is no seeded resume data: use real PDF and Word resumes (about ten, including one scan, which is a PDF made by photographing or scanning a paper page). Sign in as admin or `consultant@demo.test` and use a requisition that is **Open**. Three optional server settings switch on extra parts, see the steps: `ENCRYPTION_KEY` (client storage), `OCR_PROVIDER=claude` with `ANTHROPIC_API_KEY` (scans). On a hosted copy the Vercel Blob store must exist (see `roadmap-and-decisions.md`).

**Upload, one or many (T7.2, T7.3)**
- [ ] On a requisition, the Submit a profile card now has one file box that accepts several files (PDF or Word, up to 10 MB each). Pick three files and press "Upload and read": each shows Uploading, Reading, then "Ready to review" with notes such as "2 fields to check".
- [ ] A file over 4 MB, which was refused before, now works (up to 10 MB). One over 10 MB is listed as "Over 10 MB" and the others still go through.
- [ ] A `.txt` file renamed to `.pdf`, and a picture renamed to `.docx`, are refused ("Only PDF and Word"), and nothing is left in the queue.
- [ ] The new card "Resumes waiting for review" lists each file with the name the reader found, where it came from, and badges. Nothing in it is visible to the client.
- [ ] Review opens the form pre-filled; submitting removes it from the queue, and the profile has a "Download original resume" link. The consultant can also add skills, location, education and previous employers.
- [ ] Discard removes a file from the queue and deletes it.
- [ ] On a requisition that is on hold or cancelled the uploader is not shown and an upload by other means is refused.
- [ ] A candidate you submit shows their education (one per line) and previous employers on their candidate page. Submitting the same person again adds to those lists; it does not replace them.

**What the reader found, and what it is unsure about (T7.5, T7.6)**
- [ ] On a normal resume the form is pre-filled with name, phone, email, company, experience, CTCs and notice period, and now also skills, education and previous employers when the resume has headings such as "Skills", "Education", "Experience".
- [ ] Where the reader only guessed (for example a name that is not on the first line, two different phone numbers or emails, or a company taken from a sentence), the field shows "Check this: the reader was unsure." and the queue row says how many fields to check.
- [ ] "Read again" on a queue row reads the stored file once more and returns to the review form, saying so. (It matters after the reader is improved.)
- [ ] A resume with no headings still works: skills, education and employers are simply empty.

**Scanned resumes (T7.1)**
- [ ] Without OCR set up: upload a scanned PDF. The queue row says "Scan: fill by hand", the review form says it looks like a scan, and the file is still attached.
- [ ] Settings, "Resume reading and client storage": "Scanned resumes (OCR)" says Off.
- [ ] With `OCR_PROVIDER=claude` and `ANTHROPIC_API_KEY` set (restart the server): the same scan is read, the row says "Read from a scan", and the form is pre-filled. Note the page images go to Anthropic, so only do this once your privacy policy says so.
- [ ] If the key is wrong, the upload still succeeds and falls back to "fill by hand". It never fails the upload.

**Client's own storage (T7.4)**
You need a real S3-compatible bucket with a few PDF or Word files in a folder (for example a test bucket on AWS S3 or Cloudflare R2) and an access key with read-only access to it. A bucket on your own computer will not work: addresses inside a private network are refused on purpose.
- [ ] Settings, "Resume reading and client storage", shows "Key for client storage passwords: Not set" until `ENCRYPTION_KEY` (16+ random characters) is in the server settings; the Connect button is disabled until then.
- [ ] With the key set, add a connection: name, endpoint (https), region, bucket, folder, access key and secret key. A wrong secret says the keys were refused; a wrong bucket says it was not found; `http://...` or `https://localhost` or `https://10.0.0.5` are refused as private. Nothing is saved on failure.
- [ ] A good connection is listed with its bucket, endpoint and client, and the keys are not shown anywhere (not even in the page source).
- [ ] On a requisition (for that client), the review card shows "Import from the client's storage" with the connection. Click it: the new PDF and Word files in the folder are listed. Tick two and import: they appear in the queue marked "from client storage". Open the list again: those two are no longer offered.
- [ ] A connection tied to one client does not appear on another client's requisitions.
- [ ] Scanned files from client storage are never sent to the outside reader, even with OCR on (they say "fill by hand").
- [ ] "Disconnect and delete keys" removes the connection.

**Keep corrections as examples (T7.7)**
- [ ] Settings shows "Keep corrections" off. Switch it on, review a resume, change the experience and add a skill, and submit. The "kept so far" count goes up. Names, phones and emails are never kept.
- [ ] Switch it off, correct something, submit: the count does not change. "Delete the N kept" empties it.

**Deleting a candidate's files (T7.8)**
- [ ] As admin, a candidate page has a "Resume files" card. Tick the box and delete: the "Download original resume" links on that candidate's history are gone, the files are removed from storage, and the card says when. Their details and history remain.
- [ ] A consultant does not see the card.

**Security checks**
- [ ] A client user cannot reach `/api/resume/upload` or any resume download (not found or refused).
- [ ] A consultant cannot add resumes to a requisition of a client they are not assigned to (the page is "not found").
- [ ] A resume link typed as `javascript:alert(1)` in "Resume link" is refused with a message; a normal `https://` link works and shows in the portal.
- [ ] Replace a stored resume file on disk (the `uploads` folder) with a different file, then use "Download original resume": the download is refused with "failed its integrity check". Putting the right file back works again.
- [ ] Settings page headers: in the browser's developer tools (Network, any page) the response has `X-Content-Type-Options: nosniff`, `X-Frame-Options: SAMEORIGIN` and `Referrer-Policy`.
- [ ] Run `npm run jobs:run -- --force cleanup`: the summary has `imports` and `resumes` counts (old, unfinished uploads and import sheets are deleted).

**Done when:** ten resumes, including a scan, are uploaded together and land in a review queue with fields pre-filled.

## T8. Sharing profiles with the client
Apply the new migration first (`npm run db:deploy`), then `npm run demo:reset`: the Senior Accountant requisition (Acme Textiles) already has a shared pack of three candidates that has been opened a few times. Sheets and packs need no setup beyond that; email and WhatsApp delivery follow the same settings as the other messages (the demo and the `console` providers never send anything real). Sign in as admin or `consultant@demo.test` unless a step says otherwise.

**The sheet and what is hidden (T8.1, T8.2, T8.5, T8.9)**
- [ ] On Senior Accountant, "Shared with the client" lists the existing pack with how many times it was opened and which candidates were looked at. Tick two profiles and press "Review and share the ticked".
- [ ] The review page shows each candidate as a sheet: name, experience, location, current employer, expected CTC (not current CTC), notice period, skills, education, earlier employers. There is no phone, email, address, link or resume anywhere on it.
- [ ] In a candidate's "pitch", type a phone number, an email and a LinkedIn address, and in "reason for change" type `Flat 4B, Rose Apartments, Pin code 560001`. Send the pack, open the link (below): those details show as `[hidden]`, `[link hidden]` or `[address hidden]`.
- [ ] A salary written in the pitch (`expects 850000`) is left alone.
- [ ] The review page needs the "I have checked each sheet" box ticked before anything is created.
- [ ] A rejected candidate is not offered for sharing.

**Blind mode and watermark (T8.3, T8.10)**
- [ ] Settings, feature switches: two new switches under Requisition tracker, "Blind profiles" (off by default) and "Profile sheet watermark" (on). On a client page they can be overridden per client.
- [ ] Switch Blind profiles on for Acme Textiles. Re-open the review page: names are initials (`P. N.`), employers and earlier employers are gone, and the pitch no longer contains the person's name or employers (shown as `[withheld]`). The same applies to the client portal.
- [ ] With the watermark on, the consultancy's name is faintly tiled across each sheet; switch it off for the client and it disappears, while masking still applies.

**Sending a pack (T8.4, T8.6)**
- [ ] Choose a link life (7 to 90 days), write a message, tick Email and/or WhatsApp for a client contact, tick the confirm box and create the pack. The requisition then shows it as Live with its link, and the delivery rows ("Email to ... queued/sent").
- [ ] Run `npm run jobs:run -- --force deliver`: the row changes to sent (a real email only goes out outside the demo and with a real provider). A contact with no phone or email has those boxes disabled.
- [ ] If WhatsApp is switched off for the client, the pack is still created and the page says the WhatsApp message was skipped.
- [ ] Creating a pack with candidates from another requisition (by editing the address) is refused.

**Opening the link (T8.7, T8.8)**
- [ ] In a private window (not signed in), open the pack link: the consultancy's logo and name, the role, your message, and the list of candidates with their stage. Click one: the full sheet.
- [ ] Back as staff, the pack shows "Opened N times, last ...", and the candidate you clicked is listed with a count. Reloading within five minutes does not add a count.
- [ ] From the link: Shortlist a Submitted candidate with a comment and your name. The page says thank you; staff see the stage change on the requisition with "Client (shared link)" in Activity, and the recruiter has an inbox note.
- [ ] "Request interview" and "Reject" work from the link. Offered and Joined are not offered. A candidate already rejected has no buttons.
- [ ] Change one character at the end of the link address, or use it for a different pack: "not found". A link copied from a pack of another consultancy does not work either.
- [ ] "Withdraw the link": the same address now says not found. A pack whose time ran out says the same.
- [ ] Switch "Requisition tracker" off for the client: the link says not found; switch it on and it works again.

**The original resume is never reachable (T8.9)**
- [ ] Signed in as the client (`client@demo.test`), the portal candidate page shows the same masked sheets and no "View resume" link. Opening `/api/resume/<any profile id>` as the client, or without signing in, gives "not found".
- [ ] No page source of the shared link or the portal contains a phone number, an email address or the word "resume" for a candidate.

**Housekeeping**
- [ ] `npm run jobs:run -- --force cleanup` reports `links`: the links in sent notifications older than three days are wiped from the outbox.

**Done when:** you pick three profiles, share one masked pack by WhatsApp, see that the client opened it, and the client cannot reach any contact detail or original file.

## T9. Client review and tracking
Apply the new migration first (`npm run db:deploy`), then `npm run demo:reset`. In the demo, Priya Nair (Acme, Senior Accountant) has a short conversation with an internal note, two rejected candidates carry reasons, and several candidates have been waiting a while. Reminders and escalations appear after the jobs have run: `npm run jobs:run -- --force`.

**The portal table and side panel (T9.1)**
- [ ] As the client (`client@demo.test`), open Senior Accountant. Candidates are a table: name, experience, expected CTC, notice period, stage, and how many days a candidate has been waiting for review (red from a week).
- [ ] The stage chips above filter the table ("To review", Shortlisted, ...) with counts; the filter survives clicking a candidate.
- [ ] Click a name: a side panel opens with the full masked sheet, the review buttons and the conversation. "Close" shuts it.
- [ ] No phone, email or resume link appears anywhere (see T8); with blind mode on for the client the names are initials.

**Rejection reasons (T9.2)**
- [ ] Reject from the panel without choosing a reason: refused ("Choose a reason..."). With a reason, the candidate becomes Rejected and the panel says "Rejected: Expects more than we can pay".
- [ ] "Another reason" needs a few words in the comment box.
- [ ] As staff, the requisition shows the reason under the candidate and in Activity ("Rejected: reason: comment"). The consultant's inbox says what was rejected and why.
- [ ] Shortlist and "Request interview" need no reason.

**Bulk shortlist or reject (T9.3)**
- [ ] Tick three candidates in the table and press Shortlist: all three move and a note says "3 candidates updated". Tick two others, choose a reason, Reject: both are rejected with that reason.
- [ ] Reject with no reason ticked: refused and nothing changes. Candidates already past review (Interview, Offered...) have no checkbox.
- [ ] The consultant gets one inbox note for the batch, not one per candidate.

**Notifying the consultant at once (T9.7)**
- [ ] Every client action (single, bulk or from a shared link) produces an inbox note for the requisition's recruiter (or, with no recruiter, everyone assigned to the client), naming the requisition, the action, the reason and the comment.
- [ ] If the recruiter has a WhatsApp number saved and WhatsApp reminders are on for the client, a "client_action" message is also queued (printed by the console provider, never sent for the demo). Switch WhatsApp reminders off for the client and none is queued.

**Comments on a candidate (T9.8)**
- [ ] In the portal panel, send a comment. As staff, open the requisition: under that candidate "Conversation (n)" shows it, marked Client. The recruiter has a "Client comment" note.
- [ ] As staff, add a comment without ticking Internal: the client sees it in the panel, signed with your name and the consultancy. Tick Internal: the client never sees it (check the portal), and staff see "Internal: the client cannot see this".
- [ ] The demo candidate Priya Nair already has a client question, a staff answer and an internal note.

**Chasing (T9.4)**
- [ ] On a client page (Requisitions card), "Remind this client about unreviewed candidates after (days)" can be set from 1 to 30; 0 or 31 is refused.
- [ ] With the limit at 3 days, run the jobs: candidates waiting 3 or more days produce one reminder per requisition (WhatsApp, printed), and the candidate's chaser count goes to 1. Running the jobs again the same day does nothing more.
- [ ] After the client has waited twice as long, the next run sends a second reminder; after three times as long the recruiter and the admins get an inbox note and an email "Waiting on <client>: N profiles ...", and the count shows "Admins told" on the Waiting page.
- [ ] A client without a WhatsApp contact still reaches the escalation step.
- [ ] A candidate that has been reviewed stops being chased; a requisition that is on hold is not chased.

**The tracker and the Waiting page (T9.5, T9.6)**
- [ ] A requisition shows "Where the candidates are": a count for each stage and, in red from a week, how long the oldest candidate has been waiting, with names and days.
- [ ] A new top tab, "Waiting on client", lists every unreviewed candidate across your clients, longest wait first, with role, client, recruiter, days, and how many chasers went out. "Only my requisitions" narrows it. A consultant sees only assigned clients.

**Done when:** the client rejects with a reason, the consultant is notified at once, and the "Waiting on client" page shows what is stuck and for how long.

## T10. Interview management
Apply the new migration first (`npm run db:deploy`), then `npm run demo:reset`. In the demo, Karthik S (Acme, Senior Accountant) has round 1 held with the client's feedback and round 2 scheduled with a panel; Sanjay Kulkarni (Zenith, Fleet Operations Manager) has times offered and waiting for the candidate. Times are typed and shown in India time. Reminders and messages go out when the jobs run (`npm run jobs:run -- --force`); nothing real is sent for the demo or with the `console` providers.

**Scheduling a round (T10.1, T10.7)**
- [ ] On a requisition, a candidate's card has "Interviews (n)". Open Karthik S: round 1 (Technical, done, with the client's 4/5 feedback) and round 2 (final, in person at the Acme plant, scheduled).
- [ ] For another candidate who is Submitted or Shortlisted, "Schedule a round at a set time": pick a date and time, "How" (video, phone, in person), length, a video link or place, a round name and a panel (`Ravi Kumar <ravi@acme.example>` on a line). Save: the candidate moves to Interview scheduled, and a second interview adds "Round 2".
- [ ] Refused with a message: a video call with no link, an in-person interview with no place, a link that is not `https://`, a time in the past, a length under 15 minutes, a panel line that is not an email.
- [ ] A rejected, offered or joined candidate has no schedule forms.

**Times and booking (T10.2)**
- [ ] "Offer times and let the candidate pick": give two or three times and the details, tick "Send the booking link". The interview shows "Waiting for the candidate to pick a time" with its link. Sanjay Kulkarni already has one.
- [ ] Open the link in a private window (not signed in): the consultancy, the role, the length and how, and the times. It shows no contact details and no other candidate. Pick one and confirm: "Your time is confirmed".
- [ ] Back as staff the interview is Scheduled for that time (history says booked from the link), the recruiter has an inbox note "booked an interview", and the panel was emailed the confirmation.
- [ ] Opening the same link again shows the confirmed time with "Add to my calendar". Two people picking the same time: the second is told it was just taken.
- [ ] As the client, in the portal panel for a candidate: "Offer interview times" with the same details; the consultant gets an inbox note and sends the candidate the link ("Send the booking link to the candidate").
- [ ] Changing one letter of the link says not found; so does a link from another pack, offer or consultancy.

**Move, cancel, tell everyone (T10.3)**
- [ ] On a scheduled interview: "Reschedule" needs a new time and a reason; "Cancel the interview" needs a reason. Both refuse an empty reason.
- [ ] After a reschedule, the candidate (email and WhatsApp) and the panel (email) are queued a message saying the new time and why; after a cancellation, one saying it was cancelled. Running the jobs twice does not send them twice.
- [ ] The candidate's link now shows the new time, or "This interview has been cancelled".
- [ ] A cancelled or finished interview has no move or cancel forms.

**Reminders (T10.4)**
- [ ] Schedule an interview about 20 hours ahead with a candidate email and panel emails. Run `npm run jobs:run -- --force interview-reminders`: the candidate and each panel member get one reminder, the candidate also on WhatsApp. Run it again: no new ones.
- [ ] An interview about an hour away gets the "starting soon" reminder once. One more than a day away gets nothing yet. A moved interview gets fresh reminders for its new time.

**Calendar file (T10.5)**
- [ ] On the candidate's link, "Add to my calendar" downloads `interview.ics`; it opens in Google Calendar, Outlook or Apple Calendar with the right time (India time shown correctly), length, place or video link, and a 30-minute alert.
- [ ] After a reschedule the same file (downloaded again) updates the same entry; after a cancellation it removes it.

**Feedback and the stage (T10.6, T10.7)**
- [ ] As the client, in the portal panel, a held interview offers "Give feedback": rating 1 to 5, a recommendation, strengths, concerns. Submit: the interview becomes Done, and the consultant has an inbox note and sees the feedback under the interview and in the conversation.
- [ ] Recommendation "Do not proceed" needs a reason and moves the candidate to Rejected with that reason; "Make an offer" moves them to Offered; the other two leave the stage alone for you to schedule round 2.
- [ ] Before the interview time, feedback is refused ("has not happened yet"). More than ten pieces of feedback on one interview are refused.
- [ ] As staff, "Record feedback" saves what the client said by phone, marked Staff.
- [ ] A client user cannot give feedback on another client's interview.

**No-shows (T10.8)**
- [ ] For a scheduled interview whose time has passed, "Candidate did not come" and "Panel did not come" appear; pressing one marks it. Before the time has passed they are not offered.
- [ ] The Interviews page counts them under "Last 90 days" with the number held.

**The Interviews calendar (T10.9)**
- [ ] A new top tab "Interviews" shows the week as seven day boxes, with each interview's time and the candidate's name, linking to the requisition; cancelled ones are struck through. Earlier, This week and Later move between weeks.
- [ ] "Needs attention" lists interviews waiting for a booking and held interviews with no outcome yet.
- [ ] A consultant sees only interviews at assigned clients.

**Done when:** an interview is booked through a link, both sides get reminders, and the client's feedback appears on the profile.

## T11. Offer and joining
Apply the new migration first (`npm run db:deploy`), then `npm run demo:reset`. You need the starter letter templates (Documents, Templates, "Add the starter set"; the demo has them) and, for the letter, your letterhead details. In the demo: Divya Menon (Acme, Senior Accountant) has an offer waiting for the client's approval (the demo client can approve it), Vikram Joshi (Zenith) has an offer out with the candidate, and Anand Raman (Bluewave) is a placement inside its guarantee. Messages and jobs: `npm run jobs:run -- --force`; nothing real is sent for the demo.

**Drafting and the letter (T11.1, T11.2)**
- [ ] On a candidate who has been interviewed (Interview scheduled or Offered), "Offer" has "Make an offer": designation, annual CTC, joining date, offer open until, department, location, reports to, probation, notice period, replacement guarantee (days), the candidate's address, and a CTC breakup.
- [ ] Leave the breakup empty: a standard split is made (basic 40%, house rent half of basic, special allowance for the rest) and adds up to the CTC. Type your own parts that do not add up: refused, saying by how much.
- [ ] Refused with a message: a joining date that has passed, a joining date before the last day to accept, an offer open until a day that has passed, a CTC that is not a number, a breakup that is over or short.
- [ ] Saving moves a candidate who was at Interview scheduled to Offered. A second offer for the same candidate is refused while the first is live.
- [ ] "Make the letter" with an offer-letter template: a branded PDF with the candidate's name, designation, CTC (with the amount in words), joining date and validity. "Open the offer letter" shows it. Editing the offer afterwards clears the letter, so it has to be made again.
- [ ] "Send to the client for approval" is disabled until the letter exists.

**The client approves first (T11.2)**
- [ ] As the client (`client@demo.test`), open Senior Accountant and click Divya Menon: an "Offer" block shows the designation, CTC, the breakup, joining date and validity, with "Approve this offer" and "Ask for changes". The client sees the numbers, not the letter.
- [ ] "Ask for changes" needs a note; the consultant's inbox says the client needs changes and the offer shows the note. Edit it and send it again. "Approve" tells the consultant, and the offer becomes "Approved by the client".
- [ ] The client of another consultancy or another client cannot approve it (a changed address is "not found").
- [ ] The offer cannot be sent to the candidate until it is approved.

**The candidate answers (T11.3)**
- [ ] "Send the offer to the candidate" (after approval) queues an email and a WhatsApp message with a link, and shows the link on the offer. Open it in a private window: the consultancy, role, CTC, breakup, joining date, "Open until" and "Read your offer letter (PDF)". An offer still in draft or with the client says not found at the same address.
- [ ] "Accept the offer" works once; the offer becomes Accepted and the consultant has an inbox note.
- [ ] "Decline" needs a reason: the offer becomes Declined, the candidate is moved to Rejected, and the consultant is told why.
- [ ] "I would like to discuss something" needs a note; the offer stays open, shows the candidate's note to staff, and the consultant is told.
- [ ] After the last day, the page says the time has passed and the answer buttons are gone. Changing the link by one character is "not found". The letter link works only for an offer that has been sent.

**Lapsing and reminders (T11.4)**
- [ ] Run the jobs with an offer whose last day is within two days: the candidate gets an email "closes tomorrow" and the recruiter an inbox note; running again repeats nothing.
- [ ] Set an offer's last day to yesterday (via the database or a demo date) and run the jobs: it becomes Lapsed by itself and the recruiter is told. A lapsed offer can be edited and sent again.

**Joining (T11.5, T11.7)**
- [ ] On an Accepted offer: "Candidate confirmed the joining date" marks it confirmed. "Mark as joined" with a date moves the candidate to Joined; when every opening is filled the requisition closes by itself (see Activity).
- [ ] "Did not join" needs a reason: the candidate becomes Rejected, the opening stays open, and the offer says why.
- [ ] A week before and the day before the joining date, the candidate gets an email and the recruiter an inbox note; once the date has passed without an outcome, the recruiter is nudged once.
- [ ] A joining date in the future cannot be marked as joined.

**Replacement guarantee (T11.6)**
- [ ] After "Mark as joined", the offer shows "Guarantee until <date>" (the joining date plus the guarantee days). Anand Raman in the demo is inside his.
- [ ] "Record that they left" with a date inside the guarantee: a new Open requisition is created from the original, one opening, marked as a free replacement, and the page jumps to it. The original's Activity says it was copied.
- [ ] A date after the guarantee only records the exit, with a message that no replacement was opened. A leaving date before the joining date is refused. It cannot be recorded twice.

**The pipeline (T11.8)**
- [ ] A new top tab, "Offers", shows every offer across your clients with candidate, role and client, offer, status, joining date, days left to accept and recruiter. Filters: In progress, Accepted not joined, Joined, Declined or lapsed, each with a count. A consultant sees only assigned clients.

**Done when:** an offer goes out, the candidate accepts by link, and marking joined closes the opening.

## T12. Placement fee to invoice
Apply the new migration first (`npm run db:deploy`), then `npm run demo:reset`. In the demo the clients have fee terms (Acme 8.33% of CTC, Zenith a fixed ₹85,000, Bluewave a fixed ₹60,000), Anand Raman at Bluewave is a placement billed on invoice 4, and that invoice already has a small credit note. Sign in as admin: fee terms and credit notes are admin-only. Invoicing must be on for the client (Settings).

**Fee terms per client (T12.1)**
- [ ] On a client page, a "Placement fee" card (admin only; a consultant does not see it): choose "A percentage of annual CTC" with a percentage, or "A fixed fee" in rupees, payment terms in days (0 to 120) and the replacement guarantee in days (0 to 365). Save.
- [ ] Refused with a message: a percentage of 0, over 100 or with three decimals; a fixed fee of 0; payment terms of 500 days; a guarantee of 999 days. "None set" clears the fee.
- [ ] A new offer for that client starts with the client's guarantee days in its "Replacement guarantee" box.

**A draft invoice when someone joins (T12.2)**
- [ ] Make an offer to a candidate at Acme with a CTC of ₹12,00,000, get it approved and accepted (see T11), then "Mark as joined". The message says a draft invoice was created, with its number and the fee: 8.33% of ₹12,00,000 is ₹99,960 before GST.
- [ ] Open it under Invoices: status draft, one line "Placement fee: <role>, <candidate> (8.33% of CTC ₹12,00,000)", CGST 9% and SGST 9% for a client in your state (IGST 18% for another state), due the number of payment-terms days after today. "Mark as sent" sends it like any invoice.
- [ ] Marking joined twice, or "Create the fee invoice" again on the offer, never makes a second invoice.
- [ ] For a client with no fee terms: the joining still works, the message says no invoice was made and why, and the offer shows "Create the fee invoice" once the terms are set. If invoicing is off for that client the message says so.
- [ ] With a fixed fee the line says "fixed fee" and the amount is the fee, whatever the CTC.

**Credit notes (T12.3)**
- [ ] On an issued (sent, part-paid or paid) invoice, an admin sees "Raise a credit note": a share of the invoice to credit (default 100%) and a reason. It gets a number like `CN/2026-27/0001`, the same GST split as the invoice, and shows under "Credit notes" on the invoice.
- [ ] The balance due drops by the credit. Recording a payment larger than the new balance is refused; paying exactly the balance marks the invoice paid.
- [ ] A second credit note cannot take more than what is left: after crediting 60%, asking for 50% is refused, saying how much is left. A draft invoice has no credit note option, and a consultant does not see it.
- [ ] After a candidate leaves inside the guarantee (T11), the offer links to its invoice with a note to raise a credit note there if the fee is to be refunded.
- [ ] Run `npm run jobs:run -- --force invoice-reminders`: an invoice fully credited gets no reminder, and one part-credited asks only for the balance.

**The placement list and revenue (T12.4, T12.5)**
- [ ] A new top tab, "Placements" (shown with Invoices), lists everyone who joined: role and client, joining date and CTC, fee, the invoice number with its status (draft, sent, paid), how much was credited, and the guarantee: the last day with days left, "Over", or "Left" with a link to the replacement requisition.
- [ ] "Placement revenue" at the top shows billed (with GST), received, credited back and net billed, overall and per client, largest first.
- [ ] A consultant sees only placements at assigned clients; a placement with no invoice yet shows "Make the invoice".

**Done when:** a joined candidate produces a correct GST draft invoice in one click, and a credit note can be raised later.

## T34. Job link with an Apply button
Apply the new migration first (`npm run db:deploy`). Sign in as admin or consultant and open an open requisition, for example "Accounts Manager" at Acme Textiles. For the file steps keep a small PDF resume and a small Word (.docx) resume ready, and a plain text file renamed to `resume.pdf`. Set `APP_URL` (a local `http://localhost:3000` is fine) or the card cannot show the address. Use a private window for the candidate's side.

**Making the link (T34.1, T34.2)**
- [ ] A "Job link" card shows on the requisition (staff with the manage right only; a client user never sees it). With no link yet it offers: what the page shows (Role title ticked and greyed, Location, Experience and Skills ticked, Openings and Job description not), "Show the client's name" (not ticked), and "Expires after (days)" (30). "Make a job link".
- [ ] After making it: a green "On" badge, the full address (`/j/` and a long random code) in a box, a "Copy link" button, and "0 views · 0 applications". Click "Copy link": the button says "Copied". Paste somewhere: it is the same address.
- [ ] Open "What the page shows and when it expires", untick Skills, tick Openings, set the expiry to 5, Save: the address in the box stays the same.
- [ ] "Make a new link": a message says the old one no longer works. The address in the box is different. Opening the old address (next section) shows a "not found" page.
- [ ] "Turn off": the card goes back to the make form, with a note that the earlier link was turned off. Opening the address shows "not found".
- [ ] On a requisition that is on hold, cancelled or filled: no link can be made ("Only an open requisition can have a job link").
- [ ] Under Settings, switch off "Job links" for the client: the card disappears and an address already given out shows "not found". Switch it back on.

**Sending (T34.2)**
- [ ] With a live link, "Send it to someone": enter a phone number and press Send. A message says one message was queued. With no phone and no email the card says to enter one. A phone with 6 digits, or an email with no @, is refused.
- [ ] With the WhatsApp provider on `console` and the worker running (`npm run jobs:run`), the console shows the message "Hello from <consultancy>: we have a role that may suit you, <role>. See the details and apply here: <link>". If WhatsApp is off for the client the message says it was skipped.
- [ ] Enter an email too: the email arrives (or is logged on `EMAIL_PROVIDER=console`) as a notice with "A role that may suit you" and an "Open" link to the job page.
- [ ] The role named in the message never carries the client's name unless "Show the client's name" is ticked.

**The public page (T34.3)**
- [ ] Open the address in a private window, signed out. The page shows the consultancy's name and logo, the role, and the ticked facts. It does not show the client's name, the budget, the recruiter or any contact detail. It has an "Apply for this role" button.
- [ ] Tick "Job description" and save. Make sure an approved JD exists for the requisition (Job description card, approve it). The page now shows the JD. A phone number or email typed into the JD appears masked (`98XXXXXX10`, `p****a@a***.com`), a web address appears as "[link hidden]", and the client's name is replaced by "our client" even if you typed it in the JD.
- [ ] Tick "Show the client's name", Save: the client's name now shows under the consultancy's name and in the title. Phone numbers and emails in the JD are still masked.
- [ ] A made-up address (`/j/aaaaaaaaaaaaaaaaaaaaaaaaaaaa`), a turned-off link, an expired link and a link whose requisition is cancelled each show the same "not found" page, except a cancelled or filled requisition, which shows the role with "not taking applications any more" and no Apply button.
- [ ] The card now says "1 view". Reload three times in a row: still 1. A different browser or device counts as another view.

**Applying (T34.4, T34.5, T34.6)**
- [ ] Press Apply. The form asks: full name, phone, email, current company, notice period (days), expected pay (₹ lakh a year), resume, and the consent box with its wording. It shows no other candidate and no list of applicants.
- [ ] Press "Send my application" with the consent box empty: the browser or the page refuses. Fill everything, attach the text file renamed `resume.pdf`: a message says only PDF and Word resumes are accepted, and nothing is added in the app.
- [ ] Try a notice period of 400 or -1, an expected pay of 1200000 (rupees typed in full), a phone of 12345 and an email without @: each is refused with a plain message and nothing is added.
- [ ] Fill it in properly with the real PDF and send. A "Thank you, we have your application" page appears.
- [ ] Staff side, on the requisition: "Resumes waiting for review" now lists the person. "Review" opens the Submit form with the name, phone, email, company, notice period and expected CTC as the candidate typed them, and skills, education and experience guessed from the resume. The card's count says "1 application", and "Applications through the job link" shows the person with "Source: Job link", the time of the application, the time consent was given, and "Waiting for your review".
- [ ] In the client portal (sign in as the client user): the person is NOT visible. Nothing reaches the client until you press "Submit to client".
- [ ] Candidates: the person is in the pool with "applied through a job link" and a consent record "Online form" with the time of the application.
- [ ] Press "Submit to client" on the reviewed form: the profile appears, and the application row says "Submitted to client".
- [ ] Apply again from the private window with the same phone number or email: the thank-you page shows, but no second row appears anywhere.
- [ ] Apply with the phone number of someone already in the pool but a different name and company: the thank-you page shows, the application lists the name typed, the existing candidate's record is NOT changed (open it: same name and company as before).
- [ ] Mark a pool candidate "do not submit" (Candidates page), then apply as them: the same thank-you page shows (it must not say anything about the flag). On the staff card the application shows "Held: do-not-submit" with no Review button, and no resume appears in the queue.
- [ ] Press "Discard" on a waiting resume: the application row now says "Discarded".
- [ ] Fill the hidden "Website" field (use the browser's developer tools to type into it) and submit: the thank-you page shows, and nothing is added anywhere.
- [ ] Rate limit: with the form open, send 21 submissions (or uploads) from one address inside an hour. The next one says "Too many attempts. Try again in about N minutes."
- [ ] A Word (.docx) resume works the same way as the PDF. A scanned (image-only) PDF is accepted and shows in the queue as "Scan: fill by hand"; it is not sent to the outside scan reader.

**Safety**
- [ ] View the page source of the public page: it has no email address, no phone number and no internal ids other than the consultancy's folder prefix used for the upload. The address bar secret is not in any link on the page except the Apply and Back links.
- [ ] In the database, `JobLink.tokenHash` is a 64-character hex hash, never the address's code.

**Done when:** a consultant makes a link, copies it, a candidate opens it without logging in and applies, and the resume appears in the review queue with the typed details filled in.
