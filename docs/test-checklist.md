# Feature test checklist

Walk through each feature and tick it off. Each step says what to do and what you should see. If something does not match, note the step number and tell me.

**Demo logins.** Open `/demologin` and click **Explore as Admin / Consultant / Client** (no password). Or type `demo@banyanroot.in` with password `demo@123` (the consultant and client use `consultant@demo.test` and `client@demo.test` with the same password) (local only; a hosted copy uses `DEMO_PASSWORD`). Run `npm run demo:reset` or use "Reset demo data" in the top banner to start fresh:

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

## T15. Staff profiles
Apply the new migration first (`npm run db:deploy`), then `npm run demo:reset` so the demo has 16 employees across the four clients. Set `ENCRYPTION_KEY` (see `.env.example`) before saving PAN, Aadhaar or bank numbers; without it those saves say so and nothing is stored. Sign in as admin unless a step says otherwise; the consultant (`consultant@demo.test`) sees only Acme and Greenfield.

**List, search and filters (T15.1)**
- [ ] The top bar has a **People** tab. It opens Employees with a card per client showing its headcount (people who have not exited).
- [ ] Search finds by name, employee code, email or phone. The client, status, department and location filters narrow the list; "Clear" resets them. Acme's "Kavya Rao" shows as Onboarding.
- [ ] By default people who have exited are hidden; choosing the status "Exited" shows them (none yet before T17).
- [ ] As the consultant, Zenith and Bluewave employees never appear, and pasting one of their employee addresses says "not found".

**Add and edit (T15.2, T15.5)**
- [ ] "Add employee": pick a client, fill the form, save. You land on the new employee's page. A second person with the same employee code at the same client is refused ("already used"); the same code at another client is fine.
- [ ] A bad email, a phone with 8 digits, a date of birth in the future, or probation ending before joining each show a plain message and keep what you typed.
- [ ] The Details form saves changes. Designation, department, manager and pay are not in it: they change through Job history.
- [ ] Status can be switched between Onboarding and Active. On notice and Exited are read-only here.

**Job history and pay (T15.4, T15.7)**
- [ ] Record a change starting today with a new designation: the Details line and the list update at once and the old designation stays in the history table.
- [ ] A change starting in the future does not change the current designation until that date.
- [ ] Recording only a pay rise keeps the designation. As admin the table shows CTC with the percentage change; as the consultant there is no CTC column, no Pay card and no CTC box anywhere on the page.
- [ ] A manager must come from the same client; the person cannot be their own manager.

**ID numbers, encrypted (T15.2, T15.7)**
- [ ] The ID numbers card shows PAN, Aadhaar and bank account as dots with only the last four characters. Save a PAN `ABCDE1234F`: it shows `••••••234F`. A PAN like `ABCDE12345` is refused.
- [ ] Aadhaar accepts 12 digits or just the last 4; bank 6 to 18 digits; UAN 12 digits; ESI 10 or 17 digits; IFSC like `HDFC0001234`. Each wrong shape gives its own message.
- [ ] Leaving a box empty keeps the stored value. The "Remove a stored value" tick boxes clear it.
- [ ] With `ENCRYPTION_KEY` unset, saving a PAN says it is not set up and stores nothing; saving only UAN still works.
- [ ] In the database the PAN column holds text starting `v1.` (not the number). (Optional, needs a database console.)
- [ ] As admin each number has a "Show" button that reveals the full value; as the consultant there is no such button. Every Show, and every opening of the page, is written to the audit log (Settings has no screen for it yet: check the `AuditLog` table for `employee.reveal` and `employee.view_sensitive`).

**Notes**
- [ ] Add a note: it appears with your name and date. Delete removes it.

**Import (T15.3)**
- [ ] "Import from a file" explains the format. "Download an example file" gives a CSV with one example row.
- [ ] Upload the example with "Check only" ticked: it says 1 row is ready and nothing was saved. Untick and import: one employee is created.
- [ ] A file with a bad date, a repeated employee code, and a row with no name reports each row number and reason; the good rows are still imported.
- [ ] Headings such as `Employee Name`, `DOJ`, `Mobile` and `CTC` are understood. A column it does not know is listed as ignored. As the consultant, a CTC column is ignored and the page says so.
- [ ] A file with no `name` column is refused with a clear message. An Excel `.xlsx` file is not supported yet: save it as CSV first.

**Headcount and dates (T15.6, T15.8)**
- [ ] The Dashboard shows a **People** card: total headcount, a line per client, and the next 14 days of birthdays, work anniversaries and probation ends (the demo has one of each within days).
- [ ] After `npm run jobs:run -- --force`, the inbox has "Birthday today", "Work anniversary today" and "Probation ends in N days" entries on the right days; running the jobs again adds nothing (no duplicates). Only admins and the client's assigned consultants get them.
- [ ] Switch "Staff profiles" Off in Settings: the People tab, the dashboard card and the reminders disappear; switching it On brings everything back.

**Done when:** a client's employees are imported, searched, and one shows a full history with salary hidden from a lower role.

## T14. Document vault
Apply the new migration first (`npm run db:deploy`), then `npm run demo:reset` so the demo has 8 sample documents with real PDFs (this needs file storage: the local `uploads/` folder, or the Vercel Blob store on a hosted copy; if storage is missing the demo vault is simply empty). Uploads are limited to 4 MB.

**Folders and upload (T14.1)**
- [ ] The People tab has a **Document vault** sub-tab. It lists documents with client, who it is for (company or one employee), category, expiry, version and last update. Category chips, the client chips and "Search titles" narrow the list.
- [ ] With "All clients" selected there is no upload box ("Choose a client above"). Choose Acme: "Upload to Acme Textiles" opens a form with file, title, category, expiry, employee (optional) and "Show to the client".
- [ ] Upload a PDF with no title: the title becomes the category and file name. Upload a `.exe`, a `.zip`, or a PDF renamed `.docx`: each is refused with the list of accepted types. A file over 4 MB is refused.
- [ ] A document uploaded "For employee" appears on that employee's page under Documents (and the employee page has its own upload box).
- [ ] Tick "Show to the client" on a document with category ID proof: it is stored as not visible (personal papers never go to the client). On the document page the same tick for an ID, education, bank or background paper is refused with a message.

**Versions, bin and restore (T14.2)**
- [ ] Open a document, "Replace with a new version": the list shows v2 as Current and v1 is still there; "Open" and "Download" work for both.
- [ ] "Move to bin": it leaves the list; the Bin chip shows it with Restore. Restore puts it back with its versions.
- [ ] As the consultant there is no "Delete for good". As admin it is there only in the bin, and afterwards the document and its files are gone.
- [ ] A document in the bin cannot be opened from `/api/vault/<id>` and its share links stop working until it is restored.

**Share by link, and the log (T14.3, T14.7)**
- [ ] "Make a link" (1, 7 or 30 days, optional label) shows the address once. Open it in a private window (not signed in): the PDF opens (a Word or Excel file downloads instead). The link list shows "1 open".
- [ ] "Withdraw" makes the link say "This link is not available". A wrong address says the same.
- [ ] "Who opened it" lists each open and download with time and name; opens by link say "Someone with a link". The demo's Master services agreement already has three entries and a live link `/v/demo-vault-link-token`.
- [ ] Downloading a document that belongs to an employee also writes `vault.download` to the audit log.

**Expiry reminders (T14.4)**
- [ ] The demo has a contract expiring in 20 days, a licence expired 5 days ago and a registration far off. Dates and a red "Soon" or "Expired" badge show in the list. "Expiring in 30 days" shows only the first two.
- [ ] After `npm run jobs:run -- --force` the inbox of the client's consultants and the admins has "... expires in N days" and "... has expired". Running it again adds nothing. The Dashboard People card shows "2 documents expiring or expired".
- [ ] Changing an expiry date on a document and running the jobs reminds again for the new date.

**Who can see what (T14.5)**
- [ ] As the consultant (Acme and Greenfield only), Zenith's documents never appear, and the address of one (`/app/vault/<id>`, `/api/vault/<id>`) says not found.
- [ ] As the client user (`client@demo.test`) the portal header shows **Documents** with only the documents marked "Client can see" for Acme: the agreement and the leave policy, not the registration or Suresh's letter and PAN card. Opening one works; a made-up or other company's address says not found.
- [ ] Un-tick "Show to the client" on a document: it disappears from the portal list at once. Switching "Document vault" Off in Settings hides the tab and the portal page; nothing is deleted.

**Not built:** storing a client's files in their own bucket (T14.6) needs the S3 connection from T7.4.

**Done when:** a contract is uploaded, shared by an expiring link, and an expiry reminder fires.

## T13. Onboarding
Apply the new migration first (`npm run db:deploy`), then `npm run demo:reset`. The demo then has **Kavya Rao** (Acme, joining in 3 days) part-way through onboarding, and **Anand Raman** (BlueWave, marked Joined in hiring) waiting for "Start onboarding". Sending needs `ENCRYPTION_KEY` (the link is kept encrypted so reminders can resend it) and `APP_URL`. Nothing is ever sent from the demo account.

**From a joined candidate (T13.1)**
- [ ] People has an **Onboarding** sub-tab. "Joined, not yet onboarded" lists Anand Raman with his role and client. As a consultant not assigned to BlueWave, he is not listed.
- [ ] "Start onboarding" opens his onboarding page. His staff record exists (People > Employees) with name, phone, email, designation (the role he was hired for), joining date (the day he was marked Joined), status Onboarding, probation end 6 months later, and a first job-history line. Going back to the list, he is no longer under "Joined".
- [ ] Clicking "Start onboarding" twice (second tab) does not create a second employee.

**Checklist (T13.2)**
- [ ] The page shows the standard checklist by category with owner and due dates counted from the joining date. Tick a task: it is struck out with the date; tick again to undo. Overdue tasks show a red badge and the progress bar turns red.
- [ ] "Add a task" adds one with an owner and due date; "Remove" deletes a task.
- [ ] "Checklists by client": change Acme's list (one line `category | task | who | days from joining`), save. A bad line (unknown category, text in the days) is refused with its line number. Start onboarding for a new Acme joiner: they get the new list; Kavya keeps hers. Clearing the box goes back to the standard list.
- [ ] "Finish onboarding" sets the person to Active and removes them from the "In onboarding" table.

**Document request link (T13.3)**
- [ ] On Kavya's page, "Ask for documents" shows an open request: ID proof received, PAN and bank statement missing. The demo link is `/u/demo-joiner-upload-token`: open it in a private window (not signed in). It shows her first name, the consultancy's name and logo, and the three items; ID proof says "1 received".
- [ ] Upload a PDF or JPG for PAN. It says Received and the item shows "1 received". Upload for the bank item: the page says everything required is in. The staff page now shows all three received, and the files are in the vault (People > Document vault) as "Employee upload link", category ID or bank, never visible to the client.
- [ ] A `.exe`, a file over 4 MB, or a fourth file for one item is refused with a plain message. The page never shows what was uploaded earlier.
- [ ] A wrong address, a withdrawn link and an expired link each show a plain "not valid / no longer active / expired" page. "Withdraw the link" on the staff page kills it at once. "Make a new link" replaces an open one, and the old link stops working.
- [ ] The link is not in the page source of any staff list, and the database holds only its hash (plus an encrypted copy).

**Reminders (T13.4)**
- [ ] Make a request for a person with a phone and email with "Send it now" ticked: the Inbox/outbox shows a WhatsApp (`doc_request`) and an email queued. With the console WhatsApp provider the text appears in the server log with the link.
- [ ] `npm run jobs:run -- --force` straight away sends no reminder (the first is due after 2 days). Two days later it queues "Reminder: your joining documents" saying how many are missing, up to 5 times, and stops when everything required is in, the link is withdrawn or it expires. Running it twice in one round adds nothing.
- [ ] A link that was only copied (not sent from the app) gets no automatic reminders. "Send the link again" sends it by hand.
- [ ] The consultants and admin get an inbox note when the last required paper arrives.

**ID numbers (T13.5)**
- [ ] The ID numbers box on the staff record (T15) holds PAN, Aadhaar, bank, UAN and ESI; they show masked and the full number is admin-only and logged. Nothing new here beyond a link from onboarding.

**Background checks (T13.6)**
- [ ] Kavya has Identity (Clear) and Previous employment (In progress, vendor VerifyFast). "Add a check" with a PDF report: the check shows "Open report", which opens the vault page. Update a check to Clear: the finished date fills in. A Discrepancy shows red and the summary line says to speak to the client. The report is in the vault under Background check and is never client-visible.

**Welcome message (T13.7)**
- [ ] Write day-one details (at least 5 characters, under 600) and "Send welcome": confirmation names WhatsApp and/or email; it is refused when the person has no phone or email, or no joining date. The details are kept in the box for next time.

**Dashboard and probation (T13.8, T13.9)**
- [ ] The Dashboard People card shows "1 joining this week" and "1 waiting on documents" badges linking to Onboarding. The "In onboarding" table shows checklist progress, document status and background-check status, with "this week" next to Kavya.
- [ ] Two days before a joining date, with open tasks, the jobs queue "X joins in 2 days: N onboarding tasks are still open" to the admin and the client's consultants (once per day-count).
- [ ] Starting onboarding sets the probation end date 6 months after joining; the existing T15 reminder flags it in the next 14 days on the Dashboard. Switching **Onboarding** Off in Settings hides the tab and pages; nothing is deleted, and the public link stops working only when it expires or is withdrawn.

**Done when:** a joined candidate gets a document link, uploads files from a phone, and the checklist shows what is still missing.

## T16. Leave and holidays
Apply the new migration first (`npm run db:deploy`), then `npm run demo:reset`. The demo then has leave types, holidays and balances for all four clients, three approved requests and two waiting (Imran's casual leave and Lakshmi's earned leave, asked by link), and an employee link for Mohan Das at `/l/demo-leave-link-token`. Nothing is ever sent from the demo account.

**Policy and holidays (T16.1, T16.2)**
- [ ] People > **Leave** has five tabs: Requests, Team calendar, Monthly summary, Policy and holidays, Attendance files. Under Policy, choose Acme: casual 12, sick 7, earned 15 (a twelfth a month, carry 30, cap 45) and unpaid leave are listed.
- [ ] Change Acme's leave year to April and weekly offs to Saturday and Sunday: it saves. Choose zero or four weekly offs: refused. Switch back to January and Sunday.
- [ ] "Add a leave type" with code `PL`, 6 days: it appears. A repeated code, a code with spaces, or 12.3 days a year is refused. "Edit" changes it; "Remove" deletes a type nobody has used and only switches off one that has requests.
- [ ] Holidays: Acme shows the fixed-date holidays for this year (Republic Day, May Day, Independence Day, Gandhi Jayanti, Christmas, plus its state's day). Paste `2027-03-10 | Holi` plus a bad line like `tomorrow | x`: the bad line is reported with its line number and nothing is added. Without the bad line it is added; pasting it again says "already there". "Add fixed-date holidays" for next year adds those. "Copy from another client" copies that year. "Remove" deletes one.
- [ ] A new client with no leave types shows "Start with casual 12, sick 7, earned 15 and unpaid".

**Balances and ledger (T16.4)**
- [ ] Open an employee, then **Leave**. The balances show for each paid type, "taken this year" and anything waiting. For a long-serving employee at Acme: casual 12, sick 7; earned is a twelfth of 15 for each month of this year so far. A person who joined this year gets casual and sick pro-rated by months (joining month counts).
- [ ] The Ledger lists each change: yearly grant, monthly credits, leave taken, with dates. Mohan has one casual day taken: casual 11.
- [ ] "Change a balance": add 3 days with a reason; a line "Adjustment" with the reason appears and the balance goes up. Empty reason, 0 days or 400 days are refused. Nothing in the ledger can be edited or deleted.
- [ ] Opening the page again, or running the jobs again, does not credit twice.

**Requests: enter, approve, reject (T16.3)**
- [ ] Leave > Requests lists Imran's and Lakshmi's requests under "Waiting for a decision", Lakshmi's marked "asked by link". Approve Imran's: it moves to "Recently decided" as Approved, and his casual balance drops by the days. Reject Lakshmi's with a reason: Rejected, balance unchanged.
- [ ] "Enter leave for someone" (pick Acme, an employee, a type, dates) with "Approve straight away" ticked: Approved and the balance drops. Untick it: it stays waiting. Dates that overlap existing leave are refused naming the dates. A start more than a year back, a last day before the first, or a half day over two dates are refused. More days than the balance is refused saying how many are left; unpaid leave has no limit.
- [ ] A request over a weekly off or holiday counts only the working days: Friday to Monday with Sunday off counts 3; a request that falls only on off days says no leave is needed. A half day counts 0.5.
- [ ] On an approved request "Cancel and return days" puts the days back (a "Leave returned" line appears). Approving a request after its balance was reduced below the days asked is refused with the balance shown.
- [ ] Two people approving the same request at once: one succeeds, the other is told someone else just decided.

**Employee link (T16.3)**
- [ ] On Mohan's Leave page "Make the link" (90 days, "send now" ticked) shows the address once and queues WhatsApp and email (the server log shows the console WhatsApp text). A second link replaces the first; "Withdraw the link" kills it.
- [ ] Open `/l/demo-leave-link-token` in a private window (not signed in): it shows only Mohan's first name, his balances and his requests. Ask for 2 days of casual leave: "Sent". It appears in Leave > Requests as "asked by link" and the consultants and admin get an inbox note. Withdraw it from the page: it is cancelled. Asking for more than the balance, overlapping dates, or more than 14 days back is refused with a plain message. A sixth waiting request is refused.
- [ ] After a decision the employee gets a message "Your Casual leave request was approved" by WhatsApp and email (log only for the demo).
- [ ] A wrong address, an expired or withdrawn link shows "not valid / expired / no longer active". The link never shows pay, ID numbers or other people's leave.

**Calendar and summary (T16.5)**
- [ ] Team calendar for Acme shows this month with holidays named, weekly offs greyed, and names of people on leave on each day (a question mark for waiting). Earlier / Later change the month; another client shows its own calendar.
- [ ] Monthly summary for Acme, this month: a row for each employee with Taken and Balance for each leave type; the total row equals the sum of the column. Check one by hand: working days of approved leave inside the month, minus weekly offs and holidays. A request that spans two months is split between them (check the month either side). Waiting and rejected requests are not counted.
- [ ] "Download CSV" gives the same numbers as a spreadsheet, with a name like `leave-acme-textiles-2026-12.csv`. A consultant sees only their assigned clients; a made-up client in the address says not found.

**Attendance files (T16.6)**
- [ ] Attendance files shows the last six months for each client. Upload a PDF or sheet for Acme for this month: the cell shows "Uploaded" and links to the vault document (category Attendance, period set). Upload for the same month again: it becomes v2 and the first file is kept. The vault shows both.
- [ ] A `.exe`, a file over 4 MB, a missing month or a month a year ahead are refused.

**Access and switches**
- [ ] A consultant sees leave only for assigned clients (calendar, summary, requests, employees' leave pages, the CSV). A client user in the portal sees none of it.
- [ ] Dashboard People card shows "N leave requests waiting". Switching **Leave and holidays** Off in Settings hides the Leave tab and pages and the employee link page says it is off; nothing is deleted.
- [ ] `npm run jobs:run -- --force` runs "leave-accrual" and adds nothing the second time. In a new leave year it carries balances over up to each type's cap and writes a "Lapsed" line for the rest.

**Not built:** reading the numbers inside attendance files, half-day on the first or last day of a range, leave encashment (comes with T17), public holidays by state beyond the fixed dates, and anything payroll.

**Done when:** a leave request is approved, the balance drops, and the monthly summary is correct.

## T17. Exit and full and final
Apply the new migration first (`npm run db:deploy`), then `npm run demo:reset`. The demo then has Vinod Kulkarni (Acme) serving notice with his last day in 10 days, a part-done handover list and a draft full and final worksheet, and Nisha Verma (Acme) who left 40 days ago with an approved sheet. Nothing is ever sent from the demo account.

**Logging an exit (T17.1, T17.2, T17.6)**
- [ ] People > **Exits** lists Vinod under "Leaving now" with "10 days to go" and full and final "Draft", and Nisha under "Recently left". The attrition card shows 1 left in the last 12 months, 1 by choice.
- [ ] Open a different employee > **Log an exit** (or use the form on the Exits page). Choose Resignation, today as the notice date, leave the last day blank, give a reason: the last day is today plus the person's notice period, the status becomes "On notice", and a handover list (8 items) and a property list (6 items) appear with due dates counted back from the last day.
- [ ] A blank reason, a last day before the notice date, a notice date two years back, or a notice period of -5 are refused with a plain message. Logging a second exit for the same person is refused.
- [ ] "Change dates or reason" moves the last day: open items' due dates move by the same number of days and a draft worksheet is recalculated.
- [ ] Tick and untick handover and property items; add one ("Parking pass"); remove one. The progress bar follows.
- [ ] "The person is staying: withdraw" puts the person back to Active and removes the lists. Do this on your test person, not Vinod.

**Exit interview (T17.3)**
- [ ] Fill a few answers (a reason, ratings, "recommend") and save: "Saved", and the answers show again on reopening. A rating of 9 or saving it empty is refused. The main reason chosen here sets the reason group if none was set.

**Full and final worksheet (T17.4)**
- [ ] Open Vinod > Full and final. A note at the top says this is a worksheet and rules vary by company policy. Every line has a short "how" under it (days × a day's pay).
- [ ] Hand check with these inputs: joined 2019-04-01, last day 2026-12-31, gross 80,000, basic 40,000, 10 unpaid days, 12 leave days, notice 60 required and 45 served, advance 5,000, tax 10,000, gratuity covered. Expected: unpaid salary 26,667; encashment 18,462; gratuity 184,615 (8 years: 7 years 9 months counted as 8); notice shortfall 40,000 (15 days); net 174,744.
- [ ] Gratuity says "Not payable" with the reason for someone with under five years of service, unless "death or disablement" is ticked. A termination has no notice shortfall line. A person who owes more than they are owed shows "The person owes".
- [ ] Saving with letters in a number, a negative number or basic above gross is refused. Saving a worksheet with pay left at 0 while days of pay are entered is refused, asking for the monthly pay.
- [ ] "Approve this worksheet" locks the inputs ("This sheet is approved"). "Reopen" makes it editable again. Changing the last day while it is approved is refused until reopened.
- [ ] The monthly pay is not filled from the employee's CTC (salary is admin-only); a consultant who is not admin sees the same blank starting figures.

**Letters (T17.5)**
- [ ] "Make relieving letter" and "Make experience letter" (with an optional reference number) create a PDF from the consultancy's templates with the name, designation, joining date, last day and today's date filled in. They appear in the list and open under Documents. With the vault on, a copy is filed under the person as category Letter.
- [ ] A person with no joining date or no designation: the letter says which fields are missing.

**Completing and archiving (T17.7)**
- [ ] "Complete the exit" before the last day says it is available from that day. On or after it, without an approved sheet it asks you to approve or tick "complete without". On success the person is Exited with the exit date set, archived, open leave requests are cancelled and their links and document requests are closed. Their documents, leave history and vault files are still there.
- [ ] Completing the same exit twice (two tabs) works once; the other says it just changed.

**Reminders and dashboard**
- [ ] The dashboard People card shows "N leaving within 2 weeks" linking to Exits.
- [ ] `npm run jobs:run -- --force` runs "exit-reminders": it queues an inbox note for the admin and assigned consultants a week before the last day, on the day, and three days after if still open. Running it again queues nothing new.

**Attrition (T17.8)**
- [ ] Exits page: headcount-based rate for the last 12 months (exits ÷ average of opening and closing headcount), a month-by-month list of joiners and leavers, reasons, and a by-client list when you have more than one client. Check one number by hand against the staff list.

**Access and switches**
- [ ] A consultant sees exits only for assigned clients. A client user in the portal sees none of it. Switching the "Exit and full and final" feature off hides the tab and the pages.

**Not built:** the retention rule for archived records (T28), report pages (T23), a PDF of the full and final statement, tax calculation, and notice-period buy-out rules other than the waived-days and company-pays-days inputs.

**Done when:** an exit runs from resignation to relieving letter, and the F&F sheet matches a hand calculation.

## T18. Policies and handbook
Apply the new migration first (`npm run db:deploy`), then `npm run demo:reset`. The demo then has, for Acme: a Leave policy (version 1, not checked by a lawyer), a Code of conduct (version 2, checked), the POSH policy and a handbook of the three. The leave policy has been sent to everyone at Acme: some have acknowledged, some opened it, and Mohan Das waits on a demo link at `/ack/demo-policy-ack-token`. Acme's POSH committee has no external member and the 2025 annual report is not filed. Nothing is ever sent from the demo account. (PDFs need file storage; if it is not set up, the demo skips the policies.)

**Templates and legal review (T18.1, T18.7)**
- [ ] People > **Policies** lists seven starter templates: Leave, Code of conduct, POSH, Anti-harassment and discrimination, Work from home, Expense and travel, Disciplinary. Every one shows a red "Legal review needed before client use". Read two of them through for plain, sensible wording.
- [ ] "Make this policy" (pick a client) opens a form of that template's details with sensible starting values and the same warning at the top.

**Making a policy (T18.2, T18.4)**
- [ ] Make a Work from home policy for Zenith with the starting values and today as the effective date: you land on the policy page, "Open the PDF" shows your letterhead, the client name, the heading "Work From Home Policy", the numbered sections, and a centred line "DRAFT: this wording has not been checked by a lawyer" at the top. The footer says Version 1.
- [ ] Making the same policy for the same client again is refused ("already has one"). A blank required detail, or text in a number box, is refused naming the field.
- [ ] Type `**bold** | x` or `{{company}}` into a text detail: the PDF shows it as typed, not as bold or a table or a filled field.
- [ ] "Make a new version" > Change the details: change days from 2 to 3, set a new effective date, tick nothing else, add a note. Version 2 is saved, the PDF shows 3 days, "Version 2" in its footer and the new date in its first line. Version 1's PDF is unchanged in the history.
- [ ] "Edit the wording": change a sentence and save: a new version. Saving with no change is refused. Typing `{{oops}}` is refused. `{{company}}`, `{{effective}}` and `{{version}}` still fill in.
- [ ] Set "Checked by a lawyer on" to a date: the draft line disappears from that version's PDF and the policy shows a green or blue "checked" state. A future date is refused.
- [ ] Policies list shows the version, effective date and checked state. "Archive this policy" removes it from the list; "Restore" brings it back.

**Handbook (T18.3)**
- [ ] Handbooks > choose Acme: its three policies are ticked. Make "Acme Textiles employee handbook": the PDF opens with the welcome note, a Contents list numbered 1 to 3 with each policy's version and date, then each policy on its own page starting with its numbered title.
- [ ] Make a new version of the leave policy, then open the handbook: it says the leave policy "has a newer version". Make a new edition: the PDF now has the newer text. Earlier editions stay in the history.
- [ ] A handbook with no policy ticked, or a name under 3 letters, is refused. A handbook including any unchecked policy shows "Legal review needed before client use".

**Acknowledgements (T18.5)**
- [ ] Open Acme's leave policy > "Send to employees": without ticking the box about the missing legal check it is refused; with it ticked it sends to every ACTIVE, on-notice or onboarding person at Acme who has not already acknowledged this version (the server log shows the WhatsApp text and the email). The result says how many were sent and how many have no phone or email.
- [ ] Policies > "Who has and has not" (or the policy page's list) shows each person: Acknowledged, Opened not acknowledged, Sent not opened, or Could not be sent, with the date and the name they signed.
- [ ] Open `/ack/demo-policy-ack-token` in a private window (not signed in): it shows only Mohan's first name, the title and effective date, a "Read the policy (PDF)" button that opens the PDF, and a form. Submit without ticking the box or with a one-letter name: refused. Submit properly: "Thank you", and the page now shows "Confirmed on ... as <name>". Refreshing, or submitting again, changes nothing. The consultant's list shows Mohan as Acknowledged.
- [ ] A wrong address, an expired or closed link shows "not valid / expired / no longer active". Nothing else about the person or colleagues is shown.
- [ ] "Remind N who have not acknowledged" queues a reminder to each waiting person who has a phone or email, and says how many were left out (reminded in the last 2 days, five already sent). Press it twice in a row: the second time reminds no one. Without `ENCRYPTION_KEY` it says those people cannot be reminded and to make a new link.
- [ ] "Make a new link" for one person shows the address once; the old link then stops working. "Close these links" ends the issue: the links say "no longer active".
- [ ] Sending a newer version closes the earlier open send so each person holds one live link. A person who left (Exited) is not sent anything.
- [ ] The dashboard People card shows "N acknowledgements waiting".

**POSH (T18.6)**
- [ ] POSH tab: a row for each client: people, committee, and the annual report ("Overdue" for Acme: the 2025 report was due 31 January 2026).
- [ ] Open Acme: it lists the committee and says there is no external member. Edit the committee: add `Asha Trust | external | woman | 9845000002`: the note goes away and "Looks complete" shows. Try a line with a made-up role, or without a gender, or a bad term date: refused naming the line. A man as Presiding Officer, fewer than half women, or a term that has ended are each called out.
- [ ] "Record a filed report" for 2025 with a filing date: the Overdue badge changes to the 2026 report ("Not yet due" until 45 days before 31 January). A future filing date or a year far back is refused. "Remove" undoes it.
- [ ] A client with fewer than 10 people and no committee says an Internal Committee is not required below 10.
- [ ] `npm run jobs:run -- --force` runs "posh-reminders": it queues an inbox note for the admin and assigned consultants 30 days before, 7 days before, on, and 7 days after the due date while the report is unfiled. Running it again queues nothing new.

**Access and switches**
- [ ] A consultant sees policies, handbooks, sends and POSH only for assigned clients; the PDF address for another client's version says not found. A client user in the portal sees none of it. Switching "Policies and handbook" off hides the tab and pages.

**Not built:** the contents page has no page numbers (each policy starts on a new page, and the PDF footer numbers pages), policies written from scratch with no template, client sign-off or a portal view of the handbook, e-signatures beyond a typed name, translations, and automatic reminders for unacknowledged policies (the "Remind" button is manual). The wording of every template is a starting point and has not been checked by a lawyer.

**Done when:** a policy is generated for a client, sent to employees, and acknowledgements are tracked.


## T30. Department on a requisition

- [ ] Requisitions > New requisition: there is a Department box ("Which department of the client the role is in"). Log one for Orbit with department "Finance": the requisition page shows a "Finance" badge in the header and a Department line in the Requirement panel.
- [ ] Leave Department empty: the requisition saves, and no badge or line shows.
- [ ] Edit details > change the department: the activity trail says "Changed: department".
- [ ] Duplicate the requisition: the copy has the same department.
- [ ] Sign in as the client (Explore as Client): "Raise a requisition" has a Department box. Raise one with department "Accounts": it appears on the consultant's requisition with that department.
- [ ] After Reset demo data, the sample requisitions have departments (Payroll Executive: Finance and Payroll, Production Chemist: Production and Quality, Fleet Operations Manager: Operations).

**Done when:** a requisition logged for the Finance department shows "Finance" on its page, and the client can enter a department from the portal.

## T31. Match percentage on submitted profiles

- [ ] Open a requisition that has skills and a location. Each profile in the list shows a coloured "N% match with this requisition" badge (green 70 or more, blue 40 to 69, red below 40) and a line of reasons and gaps, e.g. "2 of 4 skills · same location · missing TDS".
- [ ] Upload a resume to that requisition (Upload and read > Review): above the form there is a match badge for the resume just read. Edit the skills box and submit: the profile's badge reflects the submitted details.
- [ ] A requisition with no skills, location, experience, notice or budget set says to add them to score resumes instead of showing 0%.
- [ ] A profile with no linked candidate record still shows a score from experience, notice and pay only; it never errors.
- [ ] The score on a submitted profile and the score in "Suggest from pool" for the same person agree.

**Done when:** after uploading a resume to a requisition with skills and a location, the review screen shows a match percentage, and the submitted profile keeps showing it.

## T32. Recruiter performance

- [ ] Performance in the menu opens a table with one row per recruiter: Open, Overdue, Filled, Submitted, Shortlisted (with %), Interviewed, Offered, Joined, Avg match, Days to first profile.
- [ ] Open the numbers against the Requisitions list filtered by that recruiter: Open and Overdue agree. Count one recruiter's profiles by stage on their requisitions: Submitted, Shortlisted, Interviewed, Offered and Joined agree (a rejected candidate who was once shortlisted still counts as shortlisted).
- [ ] Submit a new candidate to a requisition owned by Megha: her Submitted goes up by one after a refresh.
- [ ] Switch the range (30 days, 90 days, 6 months, a year): submitted counts change, open/overdue/filled stay the same.
- [ ] A requisition with no recruiter shows under "Not assigned to anyone".
- [ ] Signed in as a consultant (Explore as Consultant): only their own row shows, with no "Everyone" total row. As Admin: every recruiter and an "Everyone" total.
- [ ] A client user cannot open /app/performance.

**Not built:** per-source and per-client breakdowns, charts, export, and recruiter targets.

**Done when:** the numbers on the page agree with the profiles and stages on each recruiter's requisitions.

---

## T33 and T34. Pricing and brochure

Open `docs/pricing.md` and `docs/brochure/banyanroot-brochure.pdf`. Nothing to run.

- [ ] The brochure has no prices. The plan prices and limits in `pricing.md` match Settings in the app (Starter ₹999, 5 clients, 1 member; Growth ₹2,499, 25 clients, 3 members; Pro ₹4,999).
- [ ] Take the four worked examples in `pricing.md` section 3 and work each out by hand; the totals agree.
- [ ] Every claim in "In every plan" can be shown in the demo. Anything you cannot show is moved to "Coming next".
- [ ] The brochure is exactly two pages when printed (A4) and the text is readable.
- [ ] The phone number 95352 11533 is correct on both pages.

---

## T38. Resume reader keeps the whole CV

Use any real CV (PDF or Word) on an open requisition.

- [ ] "Upload and read" on one file opens the review by itself and scrolls to "Submit a profile" with Name, Phone, Email, Location, Skills and Experience filled in.
- [ ] Work history lists every job, newest first, each with its from and to dates ("Jun 2026 – Present"). The company is the employer, not the job title.
- [ ] Certifications and Languages are filled in when the CV has those sections. The current role and the summary are filled in.
- [ ] A skill that wrapped over two lines in the CV (for example "Government & Public-Sector Stakeholder Management") is one skill, not two pieces.
- [ ] The location is a city, not a piece of a sentence.
- [ ] Edit something in each new box, submit, then open the candidate: current role, summary, work history, certifications and languages are shown as edited.
- [ ] Upload the same person on a second requisition: the candidate page keeps one record, with the newer work history and the certifications and languages added together.
- [ ] Open the client's view of the profile (share sheet): none of these new details appears.
- [ ] Upload three files at once: the first opens in the review, the other two wait in "Resumes waiting for review".

**Done when:** a real CV needs only a quick check, not retyping.

---

## T37. Guided tour in the demo

Use the demo account (Explore as Admin).

- [ ] The demo banner shows "Take the tour". It does not show on a real (non-demo) consultancy.
- [ ] The button opens a panel listing the areas with a step count each. "Start from the beginning" opens the first step of the first area.
- [ ] Next on a step with a page opens that page and highlights the menu tab or section heading it talks about. The page scrolls to it.
- [ ] On "A client's page" and "One requisition in full" the tour opens the first client and the first requisition by itself.
- [ ] Back, Next, "All areas", the Esc key and the arrow keys all work. Next on the last step of an area goes to the next area. The last step says Finish.
- [ ] The panel stays open while it moves between pages, and after a browser refresh it is still on the same step.
- [ ] As Consultant (Explore as Consultant): "Team and settings" is not in the list and no step lands on a page that errors.
- [ ] On a phone-width screen the panel fits and Next is reachable.

**Done when:** every area can be walked from first step to Finish without an error page.

---

## T39. Upload resumes from the Candidates tab

- [ ] Candidates has an "Upload resumes" button. It opens a page with an uploader.
- [ ] Upload one PDF resume: after "Upload and read" the details are filled in on the same page (name, company, phone, email, skills, work history). Fields the reader was unsure of say "check this".
- [ ] Upload a .txt or an empty file: it is refused with a clear message and nothing is queued.
- [ ] Upload three resumes at once: all three show under "Read and waiting for you", and the first one opens for review.
- [ ] "Add to the pool" creates the person and opens their record with "Resume on file" and a working download link; the downloaded file is the original resume.
- [ ] Upload the same person's resume again (same phone or email): the record is updated, no second record is made, and the page says so.
- [ ] A person with the do-not-submit flag can still have a resume attached, and stays flagged.
- [ ] On a requisition, "Add from the pool" for that person: their profile shows "Download original resume".
- [ ] "Read the file again" and "Discard this resume" both work; a discarded resume is gone from the queue.
- [ ] As a client user, /app/candidates/resumes and the download link do not open.
- [ ] Admin "Delete resume files" on that candidate removes the file; the download link then goes away.

**Done when:** every item above works on the hosted demo, after the database change has been applied.
## T19. Tasks upgrade
Apply the new migration first (`npm run db:deploy`), then `npm run demo:reset`. The demo then has, for Acme, a repeating "Monthly payroll run" (checklist, two sub-tasks, a comment thread that mentions Meera, a file), an overdue "Collect signed contracts" for Greenfield (nobody has escalated it yet), tasks linked to an employee and to an invoice, a finished PF filing with a challan, an acknowledgement and a comment, and two templates. Sign in as admin unless a step says otherwise.

**Board and list (T19.1)**
- [ ] Tasks > **List** shows pending tasks earliest first, with "2/4 ticked", "1/2 sub-tasks", comment and file counts under the title, and a ↻ on repeating ones. **Board** shows To do, In progress and Done (finished in the last 14 days) as three columns. "Start", "Back", "Done" and "Reopen" move a card; the filters (Owner, Client) work on both.
- [ ] "Mark done" on the payroll task from the list does not finish it: you land on the task, which says the second sub-task and three checklist items are still open.

**Comments, files, checklist, sub-tasks (T19.2 to T19.4)**
- [ ] Open "Monthly payroll run". The thread shows two comments. Post "@Meera Iyer please check this": it says one person was told. Sign in as the consultant: Inbox shows "Santhosh R mentioned you on Monthly payroll run". "@Meera" alone also works (only one Meera). An email address such as a@b.com or "@Nobody" tells no one.
- [ ] Attach a PDF as "Challan": it appears under Files with Open and Download; Open shows the PDF. A .exe, a renamed .txt or a file over 4 MB is refused. Remove it: it goes. A consultant of another client cannot open `/api/tasks/<id>/files/<file id>` (not found).
- [ ] Tick checklist items; add three more, one per line; remove one. Add a sub-task with a due date and owner; "Done" on it from the table. A sub-task page cannot hold its own sub-tasks. Finish every sub-task and checklist item, then "Mark done" works.

**Repeating and templates (T19.5, T19.6)**
- [ ] Mark the payroll task done: a new "Monthly payroll run" appears due one month later on the same day, with the checklist reset, the sub-tasks copied (shifted a month) and the same owner. Reopen and finish it again: no second copy is made. A task due on the 31st repeats on the 28th/29th in February and returns to the 31st in March.
- [ ] Tasks > **Templates**: Acme has "Monthly payroll run". "Create task" (pick an owner) opens a new task due in 7 days with the checklist and sub-tasks. Make your own: a blank name, or "Days to finish" of 500, is refused; sub-task lines like `Collect attendance | 2` become sub-tasks due 2 days after. Editing a template does not change tasks already made; deleting it leaves them.

**Reminders and escalation (T19.7)**
- [ ] Run `npm run jobs:run -- --force` (or the demo reset, which runs it once). The admin's Inbox shows "Overdue: Collect signed contracts from new joiners" once; Meera gets "... 4 days overdue". Run again: nothing is added twice. A task due in 3 days reminds its owner once at 7, 3, 1 and 0 days. Changing a task's due date or owner lets it be escalated again.
- [ ] A task with no owner reminds the admins instead. Filings from the compliance calendar are not reminded by this job (they have their own).

**Reassign and workload (T19.8)**
- [ ] On a task, "Reassign" to Karan Shah on a client he is not assigned to (use Acme): refused. To an admin or a colleague on that client: works and the new owner gets an inbox note. As admin, tick several tasks in the list, choose a person and "Reassign ticked tasks": the message says how many moved and how many stayed (client the person is not on). The consultant has no tick boxes.
- [ ] **Workload** shows each person's open, in progress, due in 7 days and overdue counts and the bar; clicking a name opens their tasks. "Unassigned" is a row.

**Links (T19.9)**
- [ ] Open employee Imran Qureshi: "Tasks about this" shows "Confirm Imran Qureshi after probation". "Add a task" opens the new-task form already linked. On an invoice page the retainer follow-up shows. On any task, "Linked to" can be changed to one of that client's invoices, employees or requisitions, or cleared; another client's record is not in the list and cannot be forced in.

**Access**
- [ ] A consultant sees and can open only tasks of assigned clients; another client's task page says not found. Filings from the compliance calendar cannot be deleted and keep their title and date when edited.

**Not built:** drag-and-drop on the board, a requisition page panel for linked tasks (the link is stored; add `<LinkedTasks type="REQUISITION" ...>` to the requisition page after the branches merge), picking a link while creating a task, a typing-time mention picker, task notifications by email.

**Done when:** a filing task has an attached challan and a comment thread, repeats next month, and escalates when overdue.

## T20. Compliance depth
Apply the two new migrations first (`npm run db:deploy`), then `npm run demo:reset`. To try the rule screens as the platform owner, set `PLATFORM_ADMIN_EMAILS=admin@demo.test` in the server settings and restart. The demo then has, for Acme: the yearly bonus, minimum wage and gratuity reminders switched on, a Shops and Establishment licence running out in 45 days and a contract labour licence in 200 days (with renewal tasks), and filings that were filed on time and a few filed late; Zenith has a licence running out in 20 days, so its renewal task is already overdue; Mohan Das reaches five years of service in about six weeks.

**Rule library (T20.1, T20.2)**
- [ ] Compliance > **Rules** lists each rule with its due-date pattern in words, rates, a red "Not yet checked" mark and "In force". PF and ESI are all states; Professional Tax shows Karnataka, Maharashtra, Tamil Nadu, Andhra Pradesh, Telangana, West Bengal and Gujarat; LWF Karnataka, Maharashtra and Tamil Nadu; TDS has a monthly deposit and a quarterly return (24Q); there is a yearly bonus and a twice-yearly minimum wage check. As a consultant or an admin who is not the platform owner you can read it all but there are no forms.
- [ ] As the platform owner (email in `PLATFORM_ADMIN_EMAILS`) the page offers "Import the starter rules". Press it: the rules become editable and a change "imported" appears under Recent changes. Pressing it again is refused.
- [ ] Add a version: kind Professional Tax, state Karnataka, title "Professional Tax (Karnataka)", takes effect on 1 Jan next year, monthly on the 25th, tick nothing else. It says how many clients are affected and how many filings still to come were moved. The rule card now shows two versions: the old one "In force" and the new one "Starts ...". A real-looking date that does not exist (31 Apr), a day of 40, a half-yearly rule with one date, or a second version with the same start date is refused with a plain message.
- [ ] Open a Karnataka client's tasks (Tasks list): the Professional Tax filings due before the start date keep their old dates; those falling due on or after it show the 25th. A filing that is done or already past due does not change.
- [ ] A version already in force: Edit shows its date and frequency greyed out ("add a newer version"); title, rates, source, note and the "Checked" tick can change. A version that has not started can be edited fully or withdrawn; withdrawing one in force is refused.

**Notice when a rule changes (T20.6)**
- [ ] After the change above, the admin's Inbox shows "Rule change: Professional Tax (Karnataka)" naming how many of that account's clients are affected and which. Recent changes lists it with the number of clients across all accounts and "Yours: ...". Run the save again with no change: nothing new is announced.

**Filed on time or late (T20.4)**
- [ ] Compliance opens on **Filed on time**: one row per client, a column per month (last 6, or 12), with "on time", "late", "overdue" and "open" counts, and a percentage per client and overall. The Acme ESI row shows one late filing; Zenith shows late TDS and an overdue one. "Late and overdue" lists them with how many days. Choosing a client filters everything.
- [ ] Mark a filing filed with an earlier "Filed on" date: it counts on time. With a date after the due date: late by that many days. A future date is refused.

**Acknowledgement before filed (T20.5)**
- [ ] On an open PF filing, press "Mark done" in the list: you land on the task and it says the acknowledgement is not attached. Attach a PDF as Acknowledgement, set "Filed on", press "Mark as filed": it is done and the page says "Filed on ...".
- [ ] As an admin on a filing with no acknowledgement a field "file without an acknowledgement" appears: with a reason of 5 or more characters it finishes the filing, adds a comment "Marked filed without an acknowledgement: ..." and an audit entry. As a consultant the field is not there. Bonus, minimum wage and licence reminders can be marked done without an acknowledgement.

**Licences and reminders (T20.3, T20.7)**
- [ ] Compliance > **Licences and options**: Acme lists two licences with days left; Zenith's shows red. Add a licence (Trade licence, runs out in 40 days): a task "Renew Trade licence ... (runs out ...)" appears in Tasks due 30 days before. Change the expiry date: the old open renewal task is replaced, not duplicated. Remove it: its open task goes. A finished renewal task is kept.
- [ ] Switch "Yearly bonus" on for Zenith and save: a "Statutory bonus payment" task due 30 November appears (and "Minimum wage revision check" tasks on 1 April and 1 October for a client with that ticked). Switching it off does not delete tasks already made.
- [ ] `npm run jobs:run -- --force` runs "gratuity-reminders": the Inbox of the admin and Meera shows "Mohan Das completes five years on ..." once. Run again: nothing new. Mohan's client must have "Gratuity milestones" ticked (Acme does).
- [ ] The existing compliance reminders (7, 3, 1, 0 days, then every 3 days when late, admins told when overdue) cover renewal, bonus and minimum wage tasks too.

**State coverage (T20.8)**
- [ ] Compliance > **State coverage** lists every state and territory with Professional Tax and Labour Welfare Fund status: Karnataka, Maharashtra and Tamil Nadu "Covered, not yet checked" for both; Delhi, Haryana, Rajasthan, UP, Uttarakhand and Himachal "Not charged" for Professional Tax; Bihar and others "Not covered". After the platform owner ticks "Checked" on the Karnataka versions in force, Karnataka shows "Checked". A state where one of your clients is located but a rule is missing is called out at the top.

**Access and switches**
- [ ] With "Compliance calendar" switched off the Compliance menu entry disappears and the pages say it is switched off. A consultant sees only assigned clients on the on-time view and licence list. A consultant cannot call the rule actions (they are sent back to the Rules page).

**Not built:** a minimum-wage table that flags employees paid under it, gratuity amounts, rule changes arriving automatically from a government feed, a per-state "checked on" history beyond the version's own date. Every date and rate in the starter library is unchecked: **confirm each with your CA before relying on it.**

**Done when:** a Karnataka client gets the correct filings with correct dates, and a changed rule updates only future tasks.

## T21. Time tracking
Apply the new migration first (`npm run db:deploy`), then `npm run demo:reset`. The demo then has about two weeks of finished time for Meera (Acme) and Karan (Zenith), some of it not billable, a typed-in entry that was corrected with a reason, a payroll task close to its 8 hour budget, and an hours budget on Acme that this month's time is close to. The switch is **Time tracking** under Settings > Features (Growth plan and up).

**Timer from anywhere (T21.1)**
- [ ] A **Time** entry is in the menu. Open a task: the right-hand column has a **Time** card with "Start timer". Press it: a strip appears at the top of every screen with the task, the client, a clock counting seconds and a **Stop** button; the task's card now says "Stop timer". Reload and move to another screen: the clock keeps counting from the real start time.
- [ ] Start a timer on a second task: the first is stopped and recorded, only one runs. Press Stop: you land on the timesheet and the entry is in this week, at least 1 minute.
- [ ] Time > Timesheet > "Start a timer" starts one from a pick list of your open tasks.
- [ ] Leave a timer overnight (or edit its start in the database to 14 hours ago) and stop it: 12 hours are recorded with the note "Capped at 12 hours" and the page says so.
- [ ] A consultant cannot start a timer on a task of a client they are not assigned to (the task page is not found).

**Typed-in and edited time (T21.2)**
- [ ] On the task's Time card, "Add time worked earlier": `1h 30m` today is saved as 1h 30m; `1:30`, `90m` and `1.5` give the same; `abc`, `0`, `25h` are refused with a plain message; a day in the future is refused.
- [ ] "Edit or remove" on an entry: changing the time without a reason is refused; with a reason the entry says "Edited" and shows "Changed: ...". The audit log has the before and after. Moving it to another day puts it in that week's timesheet.
- [ ] Removing an entry needs a reason; it goes and the audit log keeps the minutes and the reason.
- [ ] A consultant cannot change another person's entry; an admin can. A running timer has no edit form.

**Weekly timesheet (T21.3)**
- [ ] Time > Timesheet shows this week, Monday to Sunday: a row per task with client, the minutes per day, the row total and a total row. The three boxes above show total, billable and not billable. "Earlier" and "Later" move a week; "This week" returns.
- [ ] An admin sees a picker of staff and can open anyone's week (read and edit); a consultant sees only their own. Time recorded after 6:30 pm India time counts on the next day.

**Budgets (T21.4)**
- [ ] Task budget: the payroll task (8 hours) shows a red "Budget: ... % of the 8h budget used" (near or over the limit) on its Time card. Add time past 8 hours: it says "over". Tasks with no budget show nothing.
- [ ] Client budget: Time > By client > "Monthly hours budget" (admin only) sets hours per month for a client; blank clears it. A client at or above 80% shows a red line on the By client page, on the Timesheet ("Hours budget this month") and in the strip while a timer runs on that client's task; stopping a timer that crosses a limit lands on the timesheet with the warning. A consultant sees no budget form.

**Billable (T21.5)**
- [ ] A task's Time card says whether new time is billable by default, with a link to change it; new timers and typed-in time start with that. Each entry's edit form has a Billable tick. Entries show a green "Billable" or a grey "Not billable" badge.

**By client (T21.6)**
- [ ] Time > By client shows the month: tracked, billable and "billable, not invoiced" boxes; per client the total, billable, not billable and not-invoiced time, a table of tasks, and who spent what. Month arrows and a client filter work. A client with no time that month is not listed. A consultant sees only assigned clients.
- [ ] Entries carry an "invoice" marker for T22: once time is put on an hourly invoice it shows "On an invoice", cannot be edited or removed and leaves the "not invoiced" figure (this part is exercised with T22).

**Access and switches**
- [ ] With Time tracking switched off the menu entry and the strip disappear, the task page has no Time card, and the Time pages say it is switched off. A client user has none of these screens.

**Not built:** a "Time" button on every row of the task list (start from the task page, the timesheet or the strip), approval of timesheets, rounding rules, a budget per project other than the task and the client, a reminder when a timer has been running a long time, idle detection, profitability (T23.5).

**Done when:** a timer on a task shows in the timesheet and appears as a line on an hourly invoice (the invoice half arrives with T22).

## T22. Fee plans, invoicing and payments
Apply the new migration first (`npm run db:deploy`), then `npm run demo:reset`. The demo then has a fee plan for each client (Acme retainer, Zenith hourly, Greenfield per head, Bluewave fixed), a drafted hourly invoice for Zenith built from the time tracked in T21, receipts for every payment already made, TDS on Acme's open invoice and a partial credit note on Zenith's overdue one. Nothing in the demo is ever sent: email and WhatsApp go to the log. **Online payment links need your Razorpay keys, so that part can only be tried with them (see the end).**

**Fee plans (T22.1)**
- [ ] Billing > **Fee plans** lists every client with its plan in words (for example "HR retainer: ₹25,000.00 a month, plus GST · due 15 days after issue"). As a consultant you see the plans but no forms. As an admin "Set up a plan" / "Change the plan" opens the form: billing model, rate, line text, SAC, due days, day of the month, head count, start and end dates, "Draft automatically" and "Plan is active". A rate of 0, a day of 32, a SAC with letters, or an end date before the start is refused with a plain message.
- [ ] "Remove plan" deletes it (invoices already made stay).

**Scheduled invoices (T22.2)**
- [ ] On Acme, press **Draft December now** (the button names the current month): you land on a draft with one line "HR retainer, <month>" at the plan rate, CGST and SGST (Karnataka to Karnataka) added. Press it again: you land on the same draft, no second one. Fee plans shows "last drafted for <month>".
- [ ] `npm run jobs:run -- --force` includes "invoice-plans": on or after the chosen day it drafts for each active plan that has not drafted this month (retainers and per head; hourly only when there is billable time), the admins get "Draft invoice ready: ..." in the Inbox once, and running it again drafts nothing more. A plan with "Draft automatically" ticked off, a plan paused, one that starts later or has ended, and a fixed fee are left alone. Greenfield per head bills the staff recorded for the client (or the head count typed in the plan). Nothing is sent to the client by the job.

**Hourly lines from tracked time (T22.3)**
- [ ] Zenith's drafted invoice has one line per task with quantity in hours (two decimals) at the plan rate, marked "tracked time". On the Time page, By client, that time now counts as invoiced and its entries say "On an invoice" and cannot be edited or removed.
- [ ] On any draft invoice, "Tracked time" says how many hours are waiting; give a rate and "Add time as lines": lines appear, the totals change, the waiting time drops to none. Another draft shows none waiting (time is never billed twice). Remove a time line: the time is waiting again.

**PDFs (T22.4, T22.6, T22.7)**
- [ ] **Download PDF** on an invoice: your logo, name, address, GSTIN, the client, place of supply, a table of lines with SAC, quantity, rate and amount, GST split, total in figures and in words, bank and UPI details, and the payment link if there is one. A draft is stamped "DRAFT"; a cancelled one "CANCELLED". Credit notes, TDS, payments and the balance show under the total once they exist.
- [ ] A payment's **Receipt** link opens a PDF with its number, who paid, for which invoice, the amount in words and the balance left. A credit note opens as a PDF too. All three open the same way from the client's page below.

**Sending, UPI and the client's page (T22.4, T22.5, T22.10)**
- [ ] On a draft press **Send invoice** with Email and WhatsApp ticked: it becomes "sent", the page shows "Client link: /i/...". Contacts with an email or phone get a queued message (see Notifications; the demo logs them). A client with no email or phone says so. Sending twice within the hour does not queue twice. A draft with no lines cannot be sent.
- [ ] Open that link in a private window (no sign-in): the amount due, a "Pay with a UPI app" button (on a phone it opens a UPI app with the amount and invoice number filled in), bank and UPI details, a download button, and later the receipts. A draft's link, a wrong link and an invoice of a client with invoicing switched off show "not found".
- [ ] The invoice reminders (WhatsApp, weekly after the due date) now count credit notes and TDS: a fully settled invoice gets none.

**Payments and receipts (T22.6)**
- [ ] **Record payment** on a sent invoice: pick the amount, method, date and reference. The page says "Receipt RCT/2026-27/000N issued". Part payment leaves the invoice "partially paid" with the balance. A bigger amount than the balance, or a future date, is refused. The client's contacts are emailed the receipt with their link. Paying the balance makes it "paid" and the Payments box says paid.
- [ ] Receipt numbers run on their own series (RCT/year/0001) and never repeat.

**TDS (T22.8)**
- [ ] Acme's open invoice shows "TDS deducted (194J)" of 10% of the pre-GST amount, so the balance is that much lower. On any sent invoice enter a TDS amount and section: the balance drops and the status becomes "partially paid"; paying the rest makes it "paid". A TDS amount above what is still owed is refused. Entering 0 clears it. The PDF and the client's page show it.

**Credit notes and cancelling (T22.7)**
- [ ] As an admin on a sent invoice: **Credit note** with an amount before GST and a reason: "CN/2026-27/000N issued"; GST is split the way the invoice was; the balance falls. An amount that taxed would exceed the balance, or no reason, is refused. Ticking "Credit the whole invoice" on an unpaid, untouched invoice cancels it (status "void", reason shown, its tracked time freed to be billed again); on one with payments or earlier credits it is refused. Consultants do not see the credit note or cancel boxes.
- [ ] As an admin on a draft: "Cancel this draft" with a reason marks it cancelled and keeps its number; the Time report shows its time as not invoiced again.

**Ageing (T22.9)**
- [ ] Billing > **Ageing**: a row per client with what is owed in four columns (not yet due, 0 to 30, 31 to 60, over 60 days past the due date), totals, and the list of unpaid invoices. Amounts are net of payments, credit notes and TDS; drafts and cancelled invoices are left out. A consultant sees only their clients.

**Razorpay online link (T22.5), needs your keys**
- [ ] Without `RAZORPAY_KEY_ID` and `RAZORPAY_KEY_SECRET`: "Make an online payment link" is not offered and the box says what to add; sending an invoice still works and warns nothing breaks.
- [ ] With test-mode keys in the server settings: "Make an online payment link" on a sent invoice gives a short link for the balance, shown on the page, the PDF and the client's page ("Pay online"). Pay it with a Razorpay test method. In the Razorpay dashboard add a webhook to `<your site>/api/razorpay/webhook` for the event `payment_link.paid` with the secret in `RAZORPAY_WEBHOOK_SECRET`. The payment then appears by itself as "RAZORPAY", the receipt is issued and the invoice becomes paid; sending the same event again records nothing new. A call with a wrong signature is refused (401); with no secret set the endpoint says 503. After a part payment, "Make a new link for the balance" replaces the old link.

**Access and switches**
- [ ] With "Invoicing and billing" switched off for a client, that client's invoices cannot be sent, paid or credited from the screens, and the scheduled job skips its plan. A consultant works only on assigned clients' invoices. Setting fees, credit notes and cancellations are admin only. Client users have none of these screens.

**Not built:** instalments for a fixed fee (a draft is made once a month; add lines by hand for milestones), automatic late fees, refunds of an overpayment (an overpaid Razorpay amount is recorded up to the balance and flagged in the reference), a QR image for UPI, a WhatsApp template that carries the invoice link (the existing reminder text is used, the link goes by email), separate GST rates (18% only, as before), GST returns (T22 does not file anything), per-employee headcount rules for per-head plans. **M2 placement fees (T12):** the generic mechanism is a draft invoice line typed in by hand (description, quantity, rate); once the branches are merged, a "Bill this placement" button on a placed candidate should call `createDraft` in `src/lib/invoicing/service.ts` with a line for the fee.

**Done when:** a retainer invoice is generated on the 1st, paid through a link, and a receipt is issued automatically.


## T26. Search, export and bulk actions

**Search (T26.1, T26.6)**
- [ ] Press `/` anywhere in the app: the search box in the top bar is focused. Type at least 2 letters, press Enter: results are grouped (clients, candidates, requisitions, employees, invoices, tasks). A phone number in any format (with +91, spaces or a leading 0) finds the candidate. A consultant sees only hits from assigned clients; a client user has no search.
- [ ] Press `n` then `t`, `i` or `c` (outside a text box): new task, new invoice, new client open. Typing those letters in a form field does nothing special.

**Export (T26.2)**
- [ ] Open `/app/export` (or the Export button on Tasks and Invoices): pick a list, optionally a date range, download. The CSV opens in Excel with rupee amounts and accents correct and amounts as plain numbers. Employees never include pay or ID numbers. Each download appears in the audit log as "Exported". A consultant gets only their clients' rows.

**Bulk actions (T26.3)**
- [ ] Tasks: tick several, change their status in one go; as an admin also reassign them. Invoices: tick several drafts, **Send the ticked drafts**: a message says how many were sent and why any were left (no lines, invoicing off for that client).

**Saved filters (T26.4)**
- [ ] On Tasks or Invoices set filters, "Save these filters", name it: a chip appears; clicking it restores the filters; the × removes it. Views are private to you.

**Activity timeline (T26.5)**
- [ ] Task, invoice, client and employee pages end with an Activity card listing what happened, newest first, in plain words with who and when.

**Empty states (T26.7)**
- [ ] A new consultancy's Clients (admin) and Invoices lists show a button for the first step.

**Not built:** bulk change of stage, tagging and delete-to-bin (candidates and requisitions are M2 code: wire up after merge; tasks and invoices have status change, reassign and send); activity timeline on candidate and requisition pages (post-merge); empty-state buttons on the requisition list (M2).

## T23. Analytics

**Open it:** the **Reports** link in the top bar (needs the "Reports and analytics" switch; each tab also needs its own module: hiring, billing, compliance calendar, staff profiles). Client users have no reports.

**Filters and export (T23.8)**
- [ ] Period menu (last 30 or 90 days, this month, this financial year from 1 April, last 12 months, or your own dates) and the client menu change every number on the tab; the line under the filters shows the exact dates. A backwards or unreadable custom range falls back to 90 days instead of an error.
- [ ] Every chart has a "Table view" under it with the same numbers. **Download as Excel (CSV)** gives one file with all the tables of that tab; it opens in Excel with ₹ amounts as plain numbers, and appears in the audit log as "Exported". A consultant gets only their own clients' numbers; a client id from another consultancy gives "Not found".

**Hiring (T23.1 to T23.3)**
- [ ] Per client: open requisitions, profiles waiting for review, requisitions filled, average days to fill and age of the oldest open requisition. Check one client against its requisitions page by hand. In the demo, Acme's numbers should match the requisition list.
- [ ] Funnel: counts fall step by step (submitted, shortlisted, interview, offered, joined) and a profile rejected after shortlisting still counts at shortlisted. "Of previous" and "of all submitted" percentages are right for the counts shown.
- [ ] "Average days to fill" is from the day the requisition was raised to the day its first candidate joined; a requisition with nobody joined is left out. The funnel per requisition and the age buckets (0 to 15, 16 to 30, 31 to 60, over 60 days) match the requisitions.
- [ ] "By who submitted the profile" and "by where the requisition came from" show submitted, reached interview, offered and joined. A candidate source (job board, referral) is not on a profile yet, so it is not shown.

**Business (T23.4, T23.5)**
- [ ] Revenue per client counts invoices issued in the period before GST, leaving out drafts and cancelled ones; Collected counts payments dated in the period; Receivable and Overdue are as of today, net of payments, credit notes and TDS. They agree with Invoices and with Billing > Ageing.
- [ ] "Revenue against tracked hours" (needs time tracking on) shows hours tracked, billable hours and revenue per tracked hour for each client. A client with no time shows a dash.

**Compliance (T23.6)** On-time rate uses the same rule as Compliance > Tracking (filed on or before the due date, using the "filed on" date). Per client, per filing and by month due agree with that screen for the same period.

**HR (T23.7)** Headcount at the start and now, joiners (joined date in the period), leavers (exit date in the period) and attrition (leavers over the average of start and end headcount). Approved leave by type, by month the leave starts, and by weekday. Employees with no joined date count as present throughout.

**Not built:** a candidate source or recruiter field on profiles (the reports use who submitted the profile and where the requisition came from; add a source field with the M2 candidate database and group by it in `performanceBy`); costs and salaries (revenue per hour is revenue, not profit); per-client module switches inside a report (a tab is shown when the module is on for the account); saving a report view (use your browser bookmark, the address holds the filters); charts are not printable pages (the monthly branded PDF is T24).

## T24. Monthly branded report

**Set up (T24.5)** (admin) Reports > **Monthly report**. Per client: "Set up the monthly report": switch on, the day to send (2 to 28), whether it waits for your approval, email addresses and WhatsApp numbers. A day of 1 or 31, a bad email or phone number, or switching it on with nobody to send to is refused with a plain message. Consultants see the history for their clients but cannot set up or send.

**Preview and note (T24.1 to T24.3)**
- [ ] Pick a month and **Prepare / preview** for Acme: a draft opens with Compliance (on time, late, overdue and the late ones listed), Hiring (raised, open, submitted, joined with names, waiting for review), Invoices (issued, received, outstanding, overdue) and People (headcount, joiners, leavers). Check a few numbers against the Compliance, Requisitions, Invoices and Employees screens for that month. A section is missing for a client with that module switched off.
- [ ] **Open the PDF**: a branded PDF with the logo, name, address and colour, the note first, then the sections. Names containing `|`, `*` or `#` print as typed.
- [ ] Write a note and **Save note**; it shows above the numbers on screen and in the PDF. **Refresh the numbers** after changing data. A sent report has no note box and cannot be changed.

**Send (T24.4)**
- [ ] **Send now**: status becomes "sent"; "n emails queued, n WhatsApp messages queued" and the report is in the portal. Sending again says it was already sent. The email says the report is ready with a link; the link opens a page for the client with the summary and a PDF download, and works without signing in. A draft's link shows nothing (404).
- [ ] WhatsApp needs the template `ccms_monthly_report`, approved in Meta (`npm run templates:print`), and the site address (`APP_URL`). Without `APP_URL` the report still sends and says why the WhatsApp message was left out. With the client's WhatsApp reminders switched off the message is skipped.
- [ ] **On the day**: the hourly job drafts last month's report on the 1st; on the send day it sends it (or, with "wait for me to approve", reminds the admins in the inbox instead). Run it twice: nothing is sent twice. The demo's Acme report for last month is already sent; Zenith's is a draft waiting for approval.

**In the portal (T24.4)** Sign in as a client user (Acme): **Reports** appears in the top bar once a report is sent; the month opens the report page, "Download PDF" gives the same file as staff see. A client user can reach only their own company's reports. Nothing appears for a draft. A client with the portal or reports switched off sees "Not available".

**History (T24.6)** Each client's card lists its reports with month, status, sent date and a PDF link, newest first.

**Not built:** the PDF is not attached to the email (the provider has no attachments; the email carries a secret link to it instead); the secret link has no expiry or revoke (a new report has a new link); editing numbers by hand (the note is the place for commentary); reports for the current month (only completed months); quarterly or yearly reports.

## T27. Client portal depth

Sign in as the demo client user (Acme) at the portal; the staff side is **Portal** in the top bar (admin or consultant on Acme).

**Home (T27.1, T27.2)**
- [ ] The portal shows the consultancy's logo, name and colour. Above the open roles, "Needs your attention" lists: requests waiting for approval, candidate profiles waiting for review, overdue invoices and invoices due within a week, each linking to where to act; with nothing waiting it says "You are all caught up". "Upcoming interviews" lists the next interviews on this company's candidates; "Invoices to pay" lists what is owed; "Latest report" links the last monthly report. Counts agree with the requisitions and invoices.
- [ ] The raise-a-requisition form and the requisition list are unchanged. With the hiring tracker switched off for the client the home still shows the rest.

**Invoices and payment (T27.6)** Invoices: totals to pay and overdue, a row per sent invoice (never a draft) with the status, an **Open** link (the same page the emailed link opens, with the UPI and online-pay buttons) and **Pay online** when a Razorpay link exists. Cancelled invoices show "cancelled". Another company's invoices never appear.

**Send files (T27.4)** Send a PDF, JPG, PNG, Word, Excel or CSV up to 4 MB with a category and title: "Sent. Your consultant has been told." Staff see it under Portal > Files from clients (and in their inbox); **Mark received** shows "received" in the client's list. A renamed `.exe` or a text file called `.pdf` is refused; a file over 4 MB is refused. Staff downloads are written to the audit log. A client user cannot open another company's file (404). The consultancy's shared documents (Documents) work as before.

**Approvals (T27.5)**
- [ ] Staff: Portal > Approvals: pick the client, what it is (offer, attendance, invoice, other), a title, details, optionally one of the client's sent invoices and a reply-by date, then **Send request**. The client's users get an inbox notice and an email; "Approvals (1)" shows in their top bar.
- [ ] Client: approve, or ask for changes (a comment is required). Once answered it cannot be answered again; staff are told in their inbox and see the answer and comment in the list. **Withdraw** removes a pending request. Staff cannot request an approval for an unassigned client.

**Notification preferences (T27.7)** Notifications: tick the ways to be reached, set quiet hours (both ends or neither, whole hours, not the same hour) and mute individual reminder types. It saves and reopens with the same choices. These are enforced when messages are sent (see T25).

**Switches (T27.8)** Settings > Features now has "Client file uploads" and "Client approvals" under the client portal, each switchable for the account and per client. Switching one off hides its link and its page ("Not available") for that client only; switching the portal off hides everything.

**Not built:** an "ask the client to approve" button on the invoice, offer and attendance screens themselves (use Portal > Approvals; the link field covers invoices; requisition and offer records are M2); uploads larger than 4 MB (needs direct-to-storage upload, T7.3); client users replying to a request thread (one comment with the answer); a client-side search.

## T25. Notifications engine

Needs the app running with a database. With `EMAIL_PROVIDER=console` the email body is printed in the server log instead of sent.

**Preferences (T25.4)**
- [ ] Inbox > Preferences: turn Email off, save, then trigger something that emails you (e.g. assign yourself a task as another user). The row appears in Inbox > Delivery counts as *skipped*, nothing is emailed. Turn it back on.
- [ ] Set quiet hours that include the current Indian hour: the next email stays *waiting* and goes out after the end hour. Setting only one end, or the same hour twice, is refused.
- [ ] Mute "Tasks given to me": no email or WhatsApp for assignments, the bell still shows them. Turn the bell off: new notices stop appearing and the unread count ignores them.
- [ ] A client user does the same in the portal under Notifications and is held to it.

**Unsubscribe and STOP (T25.5)**
- [ ] An email to a client user has "To stop getting these emails, open ..." at the foot; an email to staff does not.
- [ ] Open the link: a page asks to confirm; nothing changes until Unsubscribe is pressed. Afterwards new emails to that address are *skipped* ("unsubscribed"). An edited or truncated link says "This link is not valid".
- [ ] Inbox > Delivery lists the address; **Allow emails again** removes it and email resumes. Only addresses this consultancy has emailed are listed.
- [ ] WhatsApp STOP reply still blocks that number (unchanged).

**Delivery screen (T25.3)** (admin only; a consultant does not see the tab and `?tab=delivery` shows the inbox)
- [ ] With the email key missing and `EMAIL_PROVIDER=resend`, messages fail; they appear under "Needs a look" with "Email is not connected yet" and the fix. After fixing the key, **Retry now** or **Retry all failed** sends them; the action is in the audit log.
- [ ] An invalid phone number shows "not a valid Indian mobile number" with no Retry button.

**Inbox (T25.6)** Filter by kind, Unread only, Mark all read, and **Older** show the next 30. Skipped (bell-off) notices never appear.

**Real delivery (T25.1, T25.2)** After following `docs/notifications-setup.md`: a real email and a real WhatsApp template message reach a test number; WhatsApp reply STOP is recorded.

**Not built:** per-consultancy unsubscribe lists; push notifications; a digest email; automatic opt-out from email bounces (the Resend bounce webhook records the bounce but does not add to the unsubscribe list); submitting templates to Meta from inside the app (done by hand in WhatsApp Manager).

## T28. Privacy and DPDP

Admin: **Settings > Privacy and data**. A consultant does not get the page (redirected).

**Policy pages (T28.1)** `/privacy` and `/terms` open without signing in and show the date; the text has `[square brackets]` to fill in. The employee joining-document link shows the consent sentence and a link to the privacy policy.

**Consent register (T28.2)** After an employee uploads a document through a joining link, the register lists them once ("employment records", "upload link", wording 2026-12); uploading again adds no second row. Filter by name or kind. **Mark withdrawn** shows the date.

**Retention (T28.3)** Shows four kinds with periods and on/off. Defaults: sent notices and unused resume uploads on, rejected candidates and former employees off. A period below the minimum is refused. With "Rejected candidates" on and a short period, run the job (`/api/cron` or the runner with `retention`): old rejected profiles disappear and each shows in "Requests handled" as a retention entry with initials only. Candidates who joined as employees are never removed this way.

**Erase (T28.4)** Search a candidate by name, choose, give a reason and type ERASE. Afterwards: the profile is gone from its requisition, the resume file is gone from storage, the person no longer appears in search, messages sent to their email or phone are gone, and "Requests handled" has one line (initials like `P*** N***`, the reason). Without the reason or the word ERASE nothing happens. Repeat for an employee: the record remains as "Former employee (erased)" with dates and pay history; their documents, notes and ID numbers are gone; a candidate profile they came from is also gone. A candidate who became an employee cannot be erased on their own (message says so). A consultant cannot reach clients not assigned to them; another consultancy's person is never found.

**Export (T28.5)** "Download their data" gives a JSON file with details, history, documents list and consents; PAN, Aadhaar and bank show only the last four characters. It is listed in "Requests handled" and in the access log.

**Access log (T28.6)** Download a resume and a vault document, reveal a PAN, export a report CSV: each appears with who and when, newest first; filter by kind; **Older** pages.

**Client storage (T28.8)** Mark a client "own storage": the badge shows. (No screen sends data to an outside AI today, so the effect is the guard; `src/lib/privacy/rules.test.ts` covers it.)

**Not built:** see docs/privacy-and-security.md.

## T29. Production readiness

Most of this needs a deployed server; only the first four can be tried locally.

- [ ] `/api/health` returns `{"status":"ok"}`; with the database stopped it returns 503 `{"status":"down"}`.
- [ ] `/api/health?deep=1` without the bearer secret returns just `ok` (no details). With `Authorization: Bearer <CRON_SECRET>` it lists `jobs`, `failedMigrations`, `settings`; with the `deliver` job last run over 10 minutes ago it answers 503 `degraded`.
- [ ] `/nothing-here` shows the branded "We could not find that page". A forced server error shows "That did not work" with a reference, never a stack trace.
- [ ] `npm run env:check` lists problems for a development `.env` (localhost URL, example secrets) and is clean for a proper production one.
- [ ] Response headers include `X-Content-Type-Options`, `X-Frame-Options`, `Referrer-Policy`, `Permissions-Policy`, `Strict-Transport-Security`.
- [ ] Open the same shared-letter, invoice or report link more than 80 times in an hour: "Too many tries" (429); try again after 30 minutes.
- [ ] With `ERROR_WEBHOOK_URL` set to a test webhook, an unhandled error posts a message with no personal data.
- [ ] `npm run load:check` on a local database prints the times and cleans up (the consultancy "Load check ..." is gone afterwards). Against a remote URL it refuses.
- [ ] The steps in `docs/production-checklist.md` (domain, HTTPS, backups and a restore on a spare database, uptime monitor, scheduler) are done and ticked there.

**Not built:** a hosted error tracker (Sentry is a documented step), automated backups (need your storage and a scheduler), a one-click admin password reset (by design: users reset their own), key rotation tooling.
## T40. Job link with an Apply button
Apply the new migration first (`npm run db:deploy`). Sign in as admin or consultant and open an open requisition, for example "Accounts Manager" at Acme Textiles. For the file steps keep a small PDF resume and a small Word (.docx) resume ready, and a plain text file renamed to `resume.pdf`. Set `APP_URL` (a local `http://localhost:3000` is fine) or the card cannot show the address. Use a private window for the candidate's side.

**Making the link (T40.1, T40.2)**
- [ ] A "Job link" card shows on the requisition (staff with the manage right only; a client user never sees it). With no link yet it offers: what the page shows (Role title ticked and greyed, Location, Experience and Skills ticked, Openings and Job description not), "Show the client's name" (not ticked), and "Expires after (days)" (30). "Make a job link".
- [ ] After making it: a green "On" badge, the full address (`/j/` and a long random code) in a box, a "Copy link" button, and "0 views · 0 applications". Click "Copy link": the button says "Copied". Paste somewhere: it is the same address.
- [ ] Open "What the page shows and when it expires", untick Skills, tick Openings, set the expiry to 5, Save: the address in the box stays the same.
- [ ] "Make a new link": a message says the old one no longer works. The address in the box is different. Opening the old address (next section) shows a "not found" page.
- [ ] "Turn off": the card goes back to the make form, with a note that the earlier link was turned off. Opening the address shows "not found".
- [ ] On a requisition that is on hold, cancelled or filled: no link can be made ("Only an open requisition can have a job link").
- [ ] Under Settings, switch off "Job links" for the client: the card disappears and an address already given out shows "not found". Switch it back on.

**Sending (T40.2)**
- [ ] With a live link, "Send it to someone": enter a phone number and press Send. A message says one message was queued. With no phone and no email the card says to enter one. A phone with 6 digits, or an email with no @, is refused.
- [ ] With the WhatsApp provider on `console` and the worker running (`npm run jobs:run`), the console shows the message "Hello from <consultancy>: we have a role that may suit you, <role>. See the details and apply here: <link>". If WhatsApp is off for the client the message says it was skipped.
- [ ] Enter an email too: the email arrives (or is logged on `EMAIL_PROVIDER=console`) as a notice with "A role that may suit you" and an "Open" link to the job page.
- [ ] The role named in the message never carries the client's name unless "Show the client's name" is ticked.

**The public page (T40.3)**
- [ ] Open the address in a private window, signed out. The page shows the consultancy's name and logo, the role, and the ticked facts. It does not show the client's name, the budget, the recruiter or any contact detail. It has an "Apply for this role" button.
- [ ] Tick "Job description" and save. Make sure an approved JD exists for the requisition (Job description card, approve it). The page now shows the JD. A phone number or email typed into the JD appears masked (`98XXXXXX10`, `p****a@a***.com`), a web address appears as "[link hidden]", and the client's name is replaced by "our client" even if you typed it in the JD.
- [ ] Tick "Show the client's name", Save: the client's name now shows under the consultancy's name and in the title. Phone numbers and emails in the JD are still masked.
- [ ] A made-up address (`/j/aaaaaaaaaaaaaaaaaaaaaaaaaaaa`), a turned-off link, an expired link and a link whose requisition is cancelled each show the same "not found" page, except a cancelled or filled requisition, which shows the role with "not taking applications any more" and no Apply button.
- [ ] The card now says "1 view". Reload three times in a row: still 1. A different browser or device counts as another view.

**Applying (T40.4, T40.5, T40.6)**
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

---

## T45. Owner console
Apply the new migration first (`npm run db:deploy`). Put the owner's sign-in email in `PLATFORM_ADMIN_EMAILS` and restart. You need three logins: the owner (an admin on that list), a customer's admin (make one in "Add a customer" below and accept its invitation in a private window), and a consultant of that customer (invite one from its Team page). For the Razorpay steps use test-mode keys in `RAZORPAY_KEY_ID` and `RAZORPAY_KEY_SECRET`, and a second webhook (see the last section). Without keys everything except the Razorpay section still works.

**Who can open it**
- [ ] Signed in as the owner: an "Owner" tab shows in the top bar of `/app`; it opens `/owner` ("Customers"). Sign out button works; "Back to my account" returns to `/app`.
- [ ] Signed in as a customer's admin: no "Owner" tab, and `/owner` and `/owner/<any id>` show the normal "We could not find that page". Same for a consultant, a client user, and someone signed out.
- [ ] With `PLATFORM_ADMIN_EMAILS` empty, nobody can open `/owner`.

**Customer list**
- [ ] The list shows each real consultancy with plan, status, users, clients, created, last sign-in ("never" if nobody has signed in), paid-until and a payment badge. The demo consultancy is not listed; the top says how many demo accounts are hidden. Your own consultancy is marked "(your account)".
- [ ] On a phone-width screen (375px) the page does not scroll sideways; the table scrolls inside its card.

**Add a customer**
- [ ] Fill name, plan, first admin's name and email, "Add customer": a one-time invitation link appears with a Copy button. The customer appears in the list with no users yet.
- [ ] Open the link in a private window, choose a password: you land in `/app` as that consultancy's admin. The link does not work a second time.
- [ ] Adding a customer with an email that already has an account is refused with a message and no empty consultancy is left in the list.

**Plan, paying and the banner**
- [ ] On the customer's page change the plan to Growth: "Plan changed" and the badge changes. Their Settings page shows the new plan.
- [ ] Record a payment: ₹2,499, today, UPI, reference "UTR1", period from today to a date a month on. The ledger shows it, "Paid until" moves to that date, the badge says "Paid".
- [ ] Record another payment whose period ends earlier: paid-until does not move back.
- [ ] Wrong entries are refused: no amount, a future payment date, an end date before the start date.
- [ ] Record a payment with a period that ended 3 days ago (use a fresh customer): the badge says "Payment due", and the customer's admin sees a blue "Payment due" banner under the top bar in `/app`; their consultant sees no banner. Repeat with a period that ended 10 days ago: the badge says "Overdue 10d" and the banner is red. In both cases the customer can still sign in and work.
- [ ] Record a payment covering today: the banner goes away.

**Pausing**
- [ ] On the customer's page enter a reason and press "Pause account". The badge says "Paused".
- [ ] The customer's admin (already signed in) reloads `/app`: they land on "This account is paused". Signing in again with the right password lands on the same page; a wrong password still says "Email or password is incorrect". Their consultant and client user get the same.
- [ ] A signed-out visitor opens a public link of that customer (a shared invoice `/inv/...`, a monthly report `/r/...`, an interview `/i/...`, a job link `/j/...`, a letter `/d/...`, an invitation `/invite/...`): each shows "This account is paused" (downloads show a short plain message). Links of other customers are unaffected.
- [ ] "Switch back on": everything works again, with nothing lost.
- [ ] The owner's own consultancy and the demo show no pause button.

**Razorpay auto-debit (test mode)**
- [ ] With no keys: the card says "Razorpay not set up" and there is no set-up button. Recording payments still works.
- [ ] With keys: "Set up auto-debit" makes it and shows an authorisation link (Copy link). In Razorpay's dashboard (test mode) a plan "Banyanroot Growth" at ₹2,499 monthly and a subscription exist. Setting it up a second time while one is live is refused.
- [ ] Open the link, authorise with a test UPI id or test card. A moment later the customer shows "Active" and a ledger row "Auto-debit" for the amount appears; "Paid until" moves a month on; Resend the same event from Razorpay's dashboard: the ledger gets no second row.
- [ ] Change the plan to Pro while the auto-debit is live: the card says it moves to the new amount from the next cycle (or says why Razorpay refused, and the plan stays as it was).
- [ ] In Razorpay's test dashboard make a charge fail (or use their webhook test): a "Failed" row shows in the ledger and paid-until does not move. When Razorpay gives up (halted) the badge turns "Overdue".
- [ ] "Cancel auto-debit": the status says cancelled, nothing more is charged, and a customer whose paid period has run out shows "Overdue".
- [ ] A request to `/api/razorpay/billing-webhook` with no or a wrong signature gets 401 and changes nothing.

**Webhook and settings**
- [ ] Razorpay dashboard, Webhooks, add `<your site>/api/razorpay/billing-webhook` with the events subscription.authenticated, .activated, .charged, .pending, .halted, .cancelled and payment.failed; put its secret in `RAZORPAY_BILLING_WEBHOOK_SECRET`. This is a separate webhook from the payment-link one.
- [ ] `npm run env:check` warns when the two keys are set and the billing secret is not, and errors when only one key is set.
- [ ] Each action above shows as an `owner.*` entry in "Your recent changes here" on the customer's page.

**Done when:** you can add a customer, record what they pay, pause and unpause them, and see an auto-debit charge land in the ledger.
