# Build plan: hiring to onboarding, HR, and the rest of the plan

Written 2 Dec 2026. This turns `features-and-workflows.md` and `roadmap-and-decisions.md` into numbered tasks with sub-tasks, so we can build and test in the same order.

**How we use it**
- One task = one piece we build and then test together. Sub-tasks are numbered `T<task>.<n>`.
- When a task is built, its test steps are added to `test-checklist.md` under the same task number, and you tick them off as before.
- Status per task: `Not started`, `Built`, `Tested`. "Exists" means a first version is already in the app and the sub-tasks describe what is added.
- Each task ends with **Done when**: the one thing you should be able to do to call it finished.

**Milestones**

| Milestone | Tasks | What you can demo after it |
|---|---|---|
| M1 Foundations | 1, 2, 3, 4 | Real team, branding, password reset, email, PDF letters |
| M2 Hire to offer | 5 to 12 | A requisition from call to joined candidate, profiles shared and tracked |
| M3 Onboard and HR | 13 to 18 | Joined candidate becomes an employee; leave, exit, policies |
| M4 Daily operations | 19 to 22, 26 | Task board, timers, hourly invoices, payment links, search and export |
| M5 Reports and portal | 23, 24, 27 | Per-client reports, monthly report, a fuller client portal |
| M7 Added after walk-through | 30, 31, 32 | Department on a requisition, match % on profiles, recruiter performance |
| M8 Selling it | 33 to 37 | Pricing and quote method, two-page brochure; seat add-ons and chain view still to build |
| M6 Launch | 28, 29 | Privacy, backups, domain, production server |

---

## M1. Foundations

### T1. Team, roles and invites (Status: Built, not yet tested)
Today users come from seed data; there is no screen for people.
- T1.1 Team page (admin): list of staff and client users with role, status, last sign-in.
- T1.2 Invite a consultant by email: one-time link, expiry, set password on first open.
- T1.3 Invite a client user for a chosen client; they land on the portal.
- T1.4 Assign and unassign consultants to clients from the team page (not only from the client page).
- T1.5 Roles with permissions (admin, consultant, client user) shown in one table; enforce on every page and action.
- T1.6 Deactivate and reactivate a user; their data stays, their sessions end.
- T1.7 Plan limits (clients and team members per plan) enforced with a clear message.
- T1.8 First real admin: create the first account without `ALLOW_SIGNUP=1`.

**Done when:** an admin invites a consultant and a client user by link, both sign in, and each sees only what their role allows.

### T2. Account setup and branding (Status: Built, not yet tested)
- T2.1 Consultancy profile screen: name, address, GSTIN, PAN, state, contact, bank and UPI details.
- T2.2 Logo upload; used on invoices, share links, portal, reports and letters.
- T2.3 Brand colour for the portal and documents (kept inside the reference palette rules for the app itself).
- T2.4 First-run checklist for a new account (add client, invite consultant, set branding) with progress.
- T2.5 Plan shown on the account with what it allows.
- T2.6 Each user's own profile: name, phone, WhatsApp number, signature image, password change. (Staff only for now; client users get theirs with the portal work in T27.)

**Done when:** a new account is set up from the checklist and its logo and details appear on an invoice and a share link.

### T3. Sign-in security and email (Status: Built, not yet tested)
- T3.1 Email provider chosen and connected; sending, bounce and failure log. (Built behind one interface with `console` and `resend`; Amazon SES or SMTP would be one more class. The Resend choice is a default, not a final decision.)
- T3.2 Forgot password and reset by email link; link expires and works once.
- T3.3 Login rate limiting and temporary lock after repeated failures.
- T3.4 Change password; sign out of all other sessions.
- T3.5 Email templates in the consultancy's branding (invite, reset, reminder, share).
- T3.6 Demo mode never sends real email.

**Done when:** a user who forgot their password gets back in by email, and ten wrong tries in a row are blocked.

### T4. Document templates and PDF engine (Status: Built, not yet tested)
Everything that produces a letter or report reuses this (offers, relieving letters, policies, invoices, monthly report).
- T4.1 Template editor: text with fields such as `{{candidate.name}}` and `{{client.name}}`, preview with sample data.
- T4.2 Template library per consultancy, with starter templates (offer, appointment, experience, relieving, warning, increment).
- T4.3 Generate a PDF from a template with the consultancy's logo and signature. (Latin text, rupee amounts and punctuation print; Hindi, Kannada and other scripts print as "?" with a warning until regional-language support. WebP logos are skipped with a warning: upload PNG or JPEG.)
- T4.4 Version history of a template; a generated document keeps the version it used.
- T4.5 Store generated files privately and open only through signed, expiring links.

**Done when:** an offer letter is generated as a branded PDF from a template and opened through an expiring link.

---

## M2. Hiring: from requisition to joined candidate

### T5. Requisition depth (Status: Built, not yet tested)
Exists: create, openings, stages, auto-close when filled, client can raise one.
- T5.1 Source field: portal, phone call, WhatsApp, email; consultant logs one on the client's behalf.
- T5.2 Fields: location, experience range, skills, budget range, notice-period limit, deadline, priority.
- T5.3 Assign a recruiter (consultant) per requisition.
- T5.4 Hold, cancel and reopen with a reason; duplicate a requisition.
- T5.5 Activity timeline per requisition (who did what, when).
- T5.6 Requisition list: filters (client, status, owner, ageing), sort, saved views.
- T5.7 Ageing and deadline alerts to the owner; overdue requisitions on the dashboard. (Built: the recruiter hears first; overdue and 60+ day alerts also go to the admins; inbox and email, no WhatsApp until a template is approved.)

**Done when:** a call from a client is logged as a requisition with all details, assigned, and shows its ageing and timeline.

### T6. Candidate database (Status: Built, not yet tested)
Today a profile only lives inside one requisition.
- T6.1 A candidate is one record across all requisitions; a profile links a candidate to a requisition.
- T6.2 Search by name, phone, email, skill, company, location, experience, CTC.
- T6.3 Tags and notes on a candidate; saved searches.
- T6.4 Full history: every requisition submitted to, outcome, who shared what.
- T6.5 Duplicate detection across the whole pool; merge two records.
- T6.6 "Suggest from pool" on a requisition: candidates matching skills and location.
- T6.7 Import candidates from a CSV or Excel file with a column-mapping step and error report.
- T6.8 Consent record per candidate (when and how consent was given), used by T28.
- T6.9 Do-not-submit flag (for example blacklisted or already placed).

Built notes: the pool is shared by all staff of the consultancy; a candidate's history is limited to clients the viewer is assigned to. Excel import reads the first sheet of an `.xlsx` (not old `.xls`). Import never changes existing candidates: people already in the pool are skipped and listed in a report.

**Done when:** a candidate submitted to two clients shows one record with both histories, and a search finds them by skill.

### T7. Resume intake, finished (Status: Built, not yet tested)
Exists: PDF and Word upload up to 4 MB, rule-based reading, pre-filled form, private storage.
- T7.1 OCR for scanned resumes.
- T7.2 Bulk upload: many resumes at once, each read and queued for review.
- T7.3 Direct-to-storage upload, lifting the 4 MB cap (about 10 MB).
- T7.4 Import from a client's own S3-compatible storage; keys stored encrypted (`ENCRYPTION_KEY`).
- T7.5 Re-read a resume; show which fields the reader was unsure about.
- T7.6 Skills, education and previous employers extracted and stored.
- T7.7 Keep the consultant's corrections (with consent) as examples for a better reader later.
- T7.8 Delete a candidate's files on request (also in T28).

Built notes: OCR reads scans through an outside model (Anthropic) and is off until `OCR_PROVIDER` and `ANTHROPIC_API_KEY` are set; it never receives files from a client's own storage. Client storage is S3-compatible only (https, public addresses, read-only). Security controls and open items for T5 to T7 are in `security-notes.md`.

**Done when:** ten resumes, including a scan, are uploaded together and land in a review queue with fields pre-filled.

### T8. Sharing profiles with the client (Status: Built, not yet tested)
The consultant-to-client handoff, with protection.
- T8.1 Masked profile sheet: a new branded PDF or page built from extracted data, never an edit of the original resume.
- T8.2 Masking rules: phone, email, links and address hidden by fixed rules; consultant reviews before sharing.
- T8.3 Blind mode switch per client (initials, employer hidden); contact-only masking stays the default.
- T8.4 Share pack: pick several profiles from a requisition and send them as one tracked link with optional expiry.
- T8.5 Candidate summary field (consultant's pitch, expected CTC, notice period, reason for change) shown on the sheet.
- T8.6 Delivery by email and WhatsApp with the link; delivery status recorded.
- T8.7 View tracking: who opened, when, how often, which profiles; revoke any time.
- T8.8 Client can shortlist, reject or ask for an interview from the link or portal (feeds T9).
- T8.9 The original resume is never reachable by a client user or link (tested).
- T8.10 Watermark on the sheet with the consultancy's name; switch independent of masking.

Built notes: the sheet is a page (print-friendly), not a PDF. Links are signed tokens made from the pack's id and `SESSION_SECRET`, so nothing secret is stored; changing `SESSION_SECRET` ends every link. The WhatsApp template `ccms_profile_pack_shared` must be submitted to Meta (`npm run templates:print`); a link inside a template variable may need a button template instead. Blind mode and watermark are two new feature switches.

**Done when:** you pick three profiles, share one masked pack by WhatsApp, see that the client opened it, and the client cannot reach any contact detail or original file.

### T9. Client review and tracking (Status: Built, not yet tested)
Exists: stage moves, shortlist and reject comments, interview request, review reminders.
- T9.1 Client portal profile list as a table with filters and a side panel for each candidate.
- T9.2 Rejection reasons (picklist plus note) reported back to the consultant.
- T9.3 Bulk shortlist or reject.
- T9.4 Chase rules: reminder after N days with no client action, N set per client; second reminder; escalate to the admin.
- T9.5 Consultant sees a tracker per requisition: submitted, awaiting review (with days waiting), shortlisted, interviews, offers, joined.
- T9.6 One page "Waiting on client" across all clients, sorted by days waiting.
- T9.7 Instant notification to the consultant on every client action, in the inbox and optionally on WhatsApp.
- T9.8 Comment thread per profile visible to both sides, with an internal-only note type for the consultant.

Built notes: chasers go at N, 2N and 3N days (N set per client) and the third step tells the recruiter and admins instead of the client. The client is not notified of staff comments (they see them when they next open the portal). The WhatsApp template `ccms_client_action` needs Meta approval like the others.

**Done when:** the client rejects with a reason, the consultant is notified at once, and the "Waiting on client" page shows what is stuck and for how long.

### T10. Interview management (Status: Built, not yet tested)
The table exists; there is no screen.
- T10.1 Schedule an interview: round, date and time, mode (in person, phone, video with link), panel, location.
- T10.2 Availability: the client gives slots, or the candidate picks from a booking page with no login.
- T10.3 Reschedule and cancel with a reason; the other side is told.
- T10.4 Reminders to candidate and panel (WhatsApp and email) the day before and an hour before.
- T10.5 Calendar file (.ics) attached to invites.
- T10.6 Feedback form: rating, strengths, concerns, recommendation; the client fills it from the portal.
- T10.7 Multiple rounds per profile; each round's outcome moves the stage.
- T10.8 No-show recorded for candidate or panel; counted in reports.
- T10.9 Interview calendar view for the consultant.

Built notes: the calendar file is a link (the candidate's page and `/api/interviews/<link>/ics`), not an email attachment, because the email sender has no attachments yet. The panel is a list of the client's people by email only (no WhatsApp). The WhatsApp template `ccms_interview_update` needs Meta approval. A "Do not proceed" or "Make an offer" recommendation moves the candidate; advance and hold leave the stage for the consultant to schedule the next round.

**Done when:** an interview is booked through a link, both sides get reminders, and the client's feedback appears on the profile.

### T11. Offer and joining (Status: Built, not yet tested)
- T11.1 Offer record: designation, CTC breakup, joining date, location, validity.
- T11.2 Offer letter generated from a template (T4); the client approves it first.
- T11.3 Candidate accepts or declines from a link; counter-offer note.
- T11.4 Offer expiry with a reminder and automatic lapse.
- T11.5 Joining tracker: confirmed, joined, did not join (with reason); reminders before the joining date.
- T11.6 Replacement guarantee period stored per placement; an early exit inside it opens a replacement requisition.
- T11.7 Marking "Joined" counts toward openings and closes the requisition when full (exists).
- T11.8 Offer pipeline view across clients.

Built notes: the client sees the offer's numbers, not the letter (it carries the candidate's address). The guarantee days are set on each offer (default 90); T12 will default them from the client's fee terms. The WhatsApp template `ccms_offer_sent` needs Meta approval. A candidate who declines is moved to Rejected; one who accepts but does not join is moved to Rejected with the reason.

**Done when:** an offer goes out, the candidate accepts by link, and marking joined closes the opening.

### T12. Placement fee to invoice (Status: Built, not yet tested)
- T12.1 Fee terms per client: percentage of CTC or a fixed fee, payment terms, guarantee days.
- T12.2 On "Joined", a draft invoice is created with the fee calculated; the consultant reviews and sends.
- T12.3 Credit note when a candidate leaves inside the guarantee period.
- T12.4 Placement list with fee, invoice status and guarantee end date.
- T12.5 Revenue per placement and per client feeds T23.

Built notes: the draft invoice is made when a candidate is marked joined (and by a button if the fee terms were set later). A credit note reduces an invoice by a share of its subtotal with the same GST split; it has its own number series (CN). It is a record in the app (shown on the invoice), not yet a separate PDF. `summarizeRevenue` in `lib/billing/placement.ts` is the figure T23 should read.

**Done when:** a joined candidate produces a correct GST draft invoice in one click, and a credit note can be raised later.

---

## M3. Onboarding and HR

### T13. Onboarding (Status: Built, not yet tested)
Built on top of T15 (KYC fields, T13.5) and T14 (uploads land in the vault). Reminders go to the new joiner only for links sent from the app. The joined-candidate list is read in one function (`joinedCandidates` in `src/lib/hr/onboarding-service.ts`) so the hiring side can change underneath it.
- T13.1 A joined candidate becomes an employee record at that client in one click (details carried over).
- T13.2 Checklist templates per client (documents, forms, IT, asset, induction) with owners and due dates.
- T13.3 Document request: a candidate-facing link (no login) to upload ID, education, previous employment and bank documents.
- T13.4 Reminders by WhatsApp and email until documents arrive.
- T13.5 KYC fields (PAN, Aadhaar reference, bank, UAN, ESI) with sensitive values stored encrypted and shown masked.
- T13.6 Background verification tracking per check: requested, in progress, clear, discrepancy; vendor name and report file.
- T13.7 Welcome message and day-one details sent to the candidate.
- T13.8 Onboarding progress on the dashboard: who is late with documents, who starts this week.
- T13.9 Probation end date and a review reminder.

**Done when:** a joined candidate gets a document link, uploads files from a phone, and the checklist shows what is still missing.

### T14. Document vault (Status: Built, not yet tested)
Built except T14.6: storing a client's files in their own bucket waits for the S3 connection in T7.4 (M2). Everything is stored with us for now. Uploads are limited to 4 MB until direct-to-storage upload (T7.3).
- T14.1 Folders per client and per employee with categories (contract, policy, ID, letter, statutory).
- T14.2 Upload, replace with version history, delete to a bin, restore.
- T14.3 Signed, expiring share links with view logging.
- T14.4 Expiry dates (contracts, licences, BGV, registrations) with reminders.
- T14.5 Access rules: consultant only sees assigned clients; client users see only their company and only documents marked visible.
- T14.6 Storage choice per client: ours or the client's own bucket (shares T7.4).
- T14.7 Every open and download logged.

**Done when:** a contract is uploaded, shared by an expiring link, and an expiry reminder fires.

### T15. Staff profiles (Status: Built, not yet tested)
The `Employee` table exists with no screen.
- T15.1 Employee list per client with search and filters (status, department, location).
- T15.2 Employee detail: personal, job, statutory numbers, documents, history, notes.
- T15.3 Bulk import employees from a spreadsheet.
- T15.4 Job history: designation, department, manager, CTC changes with effective dates.
- T15.5 Status: onboarding, active, on notice, exited.
- T15.6 Headcount per client on the dashboard and reports.
- T15.7 Sensitive fields (salary, bank, IDs) only visible to roles that need them; each view logged.
- T15.8 Birthdays, work anniversaries and probation ends as reminders.

**Done when:** a client's employees are imported, searched, and one shows a full history with salary hidden from a lower role.

### T16. Leave and holidays, basic (Status: Built, not yet tested)
Built without payroll, as agreed. Balances are a ledger (yearly grant or monthly credit, carry forward, leave taken, adjustments). Festival dates are not pre-filled: only fixed-date holidays are offered, the rest are pasted from the official list. T16.6 attendance files are stored in the document vault (category Attendance), one document per client per month, with versions; nothing reads the numbers yet.
Kept small; full payroll is out of scope.
- T16.1 Holiday calendar per client and state.
- T16.2 Leave types and policy per client (casual, sick, earned; carry-forward and caps).
- T16.3 Leave request by employee link or entered by HR; approve and reject.
- T16.4 Balances per employee, with a ledger of changes.
- T16.5 Team leave calendar and leave summary by month.
- T16.6 Attendance file upload per month (generic, reused for contract staffing and the payroll hand-off).

**Done when:** a leave request is approved, the balance drops, and the monthly summary is correct.

### T17. Exit and full and final (Status: Built, not yet tested)
The full and final sheet is always a worksheet the consultant reviews and approves, with an on-screen note that rules vary by company policy. Pay figures are typed in from the client's payroll, since salary is admin-only; leave days to encash start from the earned leave balance. Not built: T17.7 retention rule (waits for T28, so documents are simply kept) and T17.8 report pages (T23): the attrition numbers are on the Exits page and in `attritionOverview` for the reports to reuse. There is no PDF of the F&F statement yet.
- T17.1 Log a resignation or termination with last working day and reason.
- T17.2 Notice period and handover checklist with owners.
- T17.3 Exit interview form.
- T17.4 Full and final worksheet: notice shortfall, leave encashment, gratuity (rule-based with the 5-year check), bonus, deductions; consultant reviews and approves.
- T17.5 Experience and relieving letters generated from templates (T4).
- T17.6 Return of assets checklist.
- T17.7 Archive the employee; documents kept under the retention rule (T28).
- T17.8 Attrition numbers feed reports (T23).

**Done when:** an exit runs from resignation to relieving letter, and the F&F sheet matches a hand calculation.

### T18. Policies and handbook (Status: Built, not yet tested)
Seven starter templates live in code (`src/lib/hr/policy-templates.ts`), each with `reviewedOn: null` so every page and PDF says "Legal review needed before client use" until the platform owner records a lawyer's review date there. A consultant can also record the date a lawyer checked a client's version; until then its PDF carries a "not checked by a lawyer" line and sending needs a tick. Acknowledgement uses a hashed, expiring link and a typed name; reminders are manual. Not built: page numbers in the handbook's contents list, policies with no template, client sign-off, automatic acknowledgement reminders.
- T18.1 Policy templates: leave, code of conduct, POSH, anti-harassment, work from home, expense, disciplinary.
- T18.2 Fill in a client's details and generate the policy as a PDF (T4).
- T18.3 Handbook that assembles chosen policies into one document with a contents page.
- T18.4 Version history and "effective from" date.
- T18.5 Employee acknowledgement by link; the consultant sees who has and has not acknowledged.
- T18.6 POSH items: committee details, annual report reminder.
- T18.7 Legal review date shown on each template (the platform owner maintains them; wording to be checked by a lawyer before client use).

**Done when:** a policy is generated for a client, sent to employees, and acknowledgements are tracked.

---

## M4. Daily operations

### T19. Tasks upgrade (Status: Built, not yet tested)
Board and list on `/app/tasks`, a task page with comments (@mentions notify), files, checklist and sub-tasks, repeating custom tasks (next one made when you finish), per-client templates, workload view, single and admin bulk reassign, and links to an employee, invoice or requisition (shown on the employee and invoice pages). The `task-reminders` job reminds the owner at 7, 3, 1 and 0 days and tells the admins once when a task is a day late. Not built: drag-and-drop on the board (buttons instead), linking a task from the requisition page and picking the link while creating a task (set it on the task page, or via "Add a task" on a record), a mention picker (names are typed).
- T19.1 Board view by status, plus the list.
- T19.2 Comments with @mentions on a task.
- T19.3 Attachments (challan, acknowledgement, working files).
- T19.4 Sub-tasks and checklists.
- T19.5 Custom recurring tasks (monthly payroll run, quarterly review) beyond the compliance ones.
- T19.6 Task templates per client for repeating setups.
- T19.7 Reminders at 7, 3 and 1 days; escalation to the admin when overdue.
- T19.8 Reassign, bulk reassign, and workload view per consultant.
- T19.9 Tasks linked to a requisition, employee or invoice.

**Done when:** a filing task has an attached challan and a comment thread, repeats next month, and escalates when overdue.

### T20. Compliance depth (Status: Built, not yet tested)
The rules are now a library of versions (kind, state, due-date pattern, rates, an effective-from date and a checked mark), kept in the database once the platform owner imports the starter set; until then the starter rules in `src/lib/compliance/rules.ts` are used. The platform owner is an admin whose email is in `PLATFORM_ADMIN_EMAILS`. A new version applies to filings falling due on or after its date; saving tells the admins of affected clients and moves only filings still to come. Filings need an acknowledgement attached (admin override with a reason); the "Filed on time" view compares the filing date with the due date. Licences and registrations make a renewal task 30 days before they run out; bonus, minimum wage and gratuity reminders are switched on per client. **Every starter date and rate is unchecked (`verified: false`) and must be confirmed against the state notifications with a CA before clients rely on it**; the coverage list says which states have a rule and which are checked. Not built: a minimum-wage table that flags underpaid employees, gratuity amount calculation, automatic fetching of rule changes.
- T20.1 Rule library for PF, ESI, Professional Tax by state, TDS, LWF, with due dates and rates.
- T20.2 Rules maintenance screen for the platform owner, with an effective-from date on every rule.
- T20.3 Minimum wage, gratuity and bonus reminders.
- T20.4 Filed-on-time versus late tracking per client and per month.
- T20.5 Attach the acknowledgement; require it before "filed".
- T20.6 Notice when a rule changes and which clients are affected.
- T20.7 Registration expiry (shops and establishment, contract labour licence) reminders.
- T20.8 A checked state coverage list: states we cover and states we do not.

**Done when:** a Karnataka client gets the correct filings with correct dates, and a changed rule updates only future tasks.

### T21. Time tracking (Status: Built, not yet tested)
The `TimeEntry` table exists with no screen.
- T21.1 Start and stop a timer on a task from anywhere in the app.
- T21.2 Manual time entry and edit with a reason.
- T21.3 Weekly timesheet per consultant.
- T21.4 Budget hours per client or project with a warning near the limit.
- T21.5 Billable and non-billable flag.
- T21.6 Time per client report; feeds hourly invoices (T22) and profitability (T23).

**Done when:** a timer on a task shows in the timesheet and appears as a line on an hourly invoice.

### T22. Fee plans, invoicing and payments (Status: Built, not yet tested)
Exists: GST invoices with CGST, SGST, IGST split, numbering, part payments, invoice reminders.
- T22.1 Fee models per client: retainer, fixed fee, hourly, per head.
- T22.2 Scheduled invoices (monthly retainer) generated automatically as drafts.
- T22.3 Hourly lines pulled from tracked time.
- T22.4 Invoice as a branded PDF with SAC code and bank or UPI details.
- T22.5 UPI link and Razorpay payment link on the invoice; payment recorded when it clears.
- T22.6 Receipts as PDF after payment.
- T22.7 Credit notes and cancellations with numbering.
- T22.8 TDS deducted by the client recorded against the invoice.
- T22.9 Ageing report: 0 to 30, 31 to 60, 60 plus days.
- T22.10 Send invoice by email and WhatsApp; reminders until paid (exists for reminders).

**Done when:** a retainer invoice is generated on the 1st, paid through a link, and a receipt is issued automatically.

### T26. Search, export and bulk actions (Status: Built, not yet tested)
- T26.1 Global search across clients, requisitions, candidates, employees and invoices.
- T26.2 Export lists to Excel or CSV (candidates, requisitions, invoices, tasks, employees).
- T26.3 Bulk actions on lists: assign, change stage, tag, delete to bin.
- T26.4 Saved filters.
- T26.5 Activity timeline on every record.
- T26.6 Keyboard shortcuts for search and new items.
- T26.7 Empty states with a clear next step on every list.

**Done when:** one search box finds a candidate by phone, and the invoice list exports to Excel.

---

## M5. Reports and portal

### T23. Analytics (Status: Built, not yet tested)
Exists: dashboard numbers and charts.
- T23.1 Per-client report: open requisitions, profiles pending review, time to fill, ageing.
- T23.2 Hiring funnel per requisition and per client with conversion at each stage.
- T23.3 Source and recruiter performance (submitted, interviewed, placed).
- T23.4 Consultant business view: revenue per client, overdue invoices, receivables.
- T23.5 Profitability: revenue against tracked hours (needs T21).
- T23.6 Compliance on-time rate per client.
- T23.7 HR numbers: headcount, joiners, leavers, attrition, leave patterns (needs T15 to T17).
- T23.8 Date range and client filters; every chart has a table view and an export.

**Done when:** a client's report shows time to fill and funnel numbers that match the underlying records.

### T24. Monthly branded report (Status: Built, not yet tested)
- T24.1 Compile per client: compliance filed on time, requisitions and placements, pending items, invoices, headcount.
- T24.2 Branded PDF with the consultancy's logo (T4).
- T24.3 Preview and edit a summary note before sending.
- T24.4 Scheduled send on a set date by email and WhatsApp; also saved in the client portal.
- T24.5 Per-client switch and recipient list.
- T24.6 History of past reports.

**Done when:** on the set date the client receives a branded PDF and finds the same file in the portal.

### T27. Client portal depth (Status: Built, not yet tested)
Exists: requisition list, raise requisition, review profiles.
- T27.1 Portal home: what needs the client's action, open requisitions, upcoming interviews, invoices due.
- T27.2 Consultancy branding on the portal.
- T27.3 Reports and monthly reports viewable and downloadable.
- T27.4 Document upload to the consultancy (attendance, joining forms) and a shared documents area.
- T27.5 Approvals: generic approve or request-changes with comments (offer, attendance, invoice).
- T27.6 Invoices and payment links visible to the client.
- T27.7 Notification preferences for client users.
- T27.8 Everything switchable per client (exists for the portal as a whole).

**Done when:** a client user can handle a hiring week entirely from the portal without calling the consultant.

---

## M7. Added after the first full walk-through (3 Dec 2026)

Found while walking the consultancy flow end to end: onboard a client, take a requirement, assign a recruiter, upload resumes, see how the recruiter is doing.

### T30. Department on a requisition (Status: Built, not yet tested)
- T30.1 A Department field on the requisition (logged by staff, edited later, copied when a requisition is duplicated or a free replacement is raised).
- T30.2 The client portal's "Raise a requisition" form asks for the department too.
- T30.3 Shown as a badge on the requisition and in its Requirement panel; changes show in the activity trail as "Changed: department".

**Done when:** a requisition logged for the Finance department shows "Finance" on its page, and the client can enter a department from the portal.

### T31. Match percentage on submitted profiles (Status: Built, not yet tested)
Exists: "Suggest from pool" scores people already in the candidate database.
- T31.1 Each profile on a requisition shows "N% match with this requisition" with the reasons and gaps (skills, place, experience, notice, pay against budget).
- T31.2 The same score appears right after a resume is read and before it is submitted, so the recruiter sees the fit first.
- T31.3 Only criteria the requisition states are scored (same rules as the pool suggestions).

**Done when:** after uploading a resume to a requisition with skills and a location, the review screen shows a match percentage, and the submitted profile keeps showing it.

### T32. Recruiter performance (Status: Built, not yet tested)
This is the first part of T23.3 (source and recruiter performance).
- T32.1 A Performance page: one row per recruiter with requisitions open, overdue and filled, and candidates submitted, shortlisted (with the rate), interviewed, offered and joined.
- T32.2 Average match of what was submitted, and average days from logging a requisition to the first candidate going to the client.
- T32.3 Last 30 days, 90 days, 6 months or a year. Admins see everyone; a consultant sees only their own row.

**Done when:** the numbers on the page agree with the profiles and stages on each recruiter's requisitions.

Still to come from T23: source performance, per-client reports, revenue and receivables views, export.

---

## M8. Selling it (added 3 Dec 2026)

### T33. Pricing guide and quote method (Status: Written, waiting for your approval)
- T33.1 Plans by size (clients and team members), whole platform in every plan: Starter ₹999, Growth ₹2,499, Pro ₹4,999, Enterprise by quote.
- T33.2 Five-step quote, worked examples, chain formula, discount rules, cost and break-even estimate: `docs/pricing.md`.

**Done when:** you have approved or changed every price in `docs/pricing.md` section 9.

### T34. Two-page brochure (Status: Built, waiting for your approval)
- T34.1 `docs/brochure/banyanroot-brochure.html` and the PDF `docs/brochure/banyanroot-brochure.pdf`. To change the text, edit the HTML and print it to PDF again.
- T34.2 A sales brochure with no prices (quotes go through `pricing.md`). Contact line: 95352 11533, call or WhatsApp.

**Done when:** you are happy with the wording and the claims in "What you get today" and "Coming next".

### T35. Seat add-ons and plan limits in the app (Status: Not started)
- T35.1 Pro includes 10 team members; extra members at ₹399 (today Pro is unlimited in the app, so this is only a billing rule).
- T35.2 Settings shows seats used against seats paid for.

### T36. Chains: head-office view across branches (Status: Not started)
- T36.1 Today each branch is a separate account. Needs a group above consultancies, a roll-up dashboard and one invoice. Only build once a real chain asks for it.

### T38. Resume reader keeps the whole CV (Status: Built, not yet tested)
Found when the first real CV was uploaded (4 Dec 2026): the form below the upload stayed empty and the reader missed most of the CV.
- T38.1 After "Upload and read" the page opens the review of the first file by itself, with the form filled in (before, the person had to find the Review button in another card).
- T38.2 Work history: every job with its from and to dates, including the layout "Title and dates, company on the next line". Years of experience are worked out from the months.
- T38.3 Certifications and spoken languages are read, along with a summary and the current role.
- T38.4 Skills lists that wrap across lines are joined, so "Government & Public-Sector Stakeholder Management" is not cut in two. A word like "city" in the summary is no longer taken as the location.
- T38.5 The review form shows all of this as editable fields, and submitting keeps it on the candidate (work history, certifications, languages, summary, current role), shown on the candidate page. The client never sees it.
- Needs a database change first: `prisma/migrations/20261215090000_candidate_resume_details`.

**Done when:** a real two-page CV uploaded on a requisition fills in the form, every job has its dates, and the candidate page shows them after submitting.

### T39. Upload resumes from the Candidates tab (Status: Built, not yet tested)
- T39.1 "Upload resumes" on the Candidates tab opens a page where one or many PDF or Word resumes are uploaded and read, the same reader as on a requisition.
- T39.2 Each resume waits in a queue ("Read and waiting for you"). Opening one shows every detail filled in to check, including work history, certifications and languages; then "Add to the pool".
- T39.3 The original file is kept on the candidate (Resume on file, with a download link). If the phone or email is already in the pool, that record is updated and the file attached, not duplicated. Nothing goes to a client.
- T39.4 Submitting that person to a requisition later carries the resume with them. "Delete resume files" on the candidate also removes this file. Unfinished resumes are deleted after 30 days.
- Needs the database change `20261216090000_pool_resumes` (a resume in the queue no longer needs a requisition; the candidate gets three file columns).

**Done when:** a resume uploaded on the Candidates tab ends up as a person in the pool with the file attached, and can then be put on a requisition.

### T37. Guided tour in the demo (Status: Built, not yet tested)
- T37.1 A "Take the tour" button in the demo banner opens a panel with eight areas (dashboard, onboard a client, get the requirement, resumes and match %, after the submission, executive performance, tasks, people), plus Team and settings for admins.
- T37.2 Each area walks the main screen first, then the parts inside it: it opens the page, scrolls to the section and highlights it. Back, Next, All areas, Esc to close, arrow keys.
- T37.3 Only in the demo account. The text is in `src/components/tour-content.ts` and the panel in `src/components/tour.tsx`.

**Done when:** you can run the whole tour as Admin and as Consultant without a dead end.

---

## M6. Launch

### T25. Notifications engine, finished (Status: Built, not yet tested)
Built in M6: preferences enforced on send (channel, quiet hours, muted types), email unsubscribe link and page, delivery/failure screen with retry, inbox filters and paging, setup guide `docs/notifications-setup.md`. Meta template submission and provider keys need your own accounts.
Exists: in-app inbox, WhatsApp through templates (printed, not sent, until Meta is set up), reminder jobs.
- T25.1 Email channel through the provider from T3.
- T25.2 All WhatsApp templates written, submitted to Meta (`npm run templates:print`) and approved; webhook set.
- T25.3 Retries and a failure screen showing what did not send and why.
- T25.4 Per-user preferences: channel and quiet hours.
- T25.5 Opt-out handling for candidates and client users on every channel.
- T25.6 Notification centre with filters and mark all read (exists in part).

**Done when:** a real WhatsApp and a real email reach a test number, with retries visible when one fails.

### T28. Privacy and DPDP (Status: Built, not yet tested)
Built in M6: see `docs/privacy-and-security.md`. Candidate-side consent wiring waits for the M2 merge.
- T28.1 Privacy policy and terms pages, and a consent line on candidate and employee upload links.
- T28.2 Consent register (from T6.8): who agreed to what, and when.
- T28.3 Retention periods per record type with a clean-up job.
- T28.4 Delete or anonymise a candidate or employee on request, including files, with a log entry.
- T28.5 Export a person's data on request.
- T28.6 Access log screen (who viewed salary, IDs, resumes).
- T28.7 Encryption of sensitive fields and storage keys; key handling documented.
- T28.8 Rule enforced in code: a client on their own storage is never sent to a third-party AI.

**Done when:** a deletion request removes a candidate everywhere and leaves only a log entry.

### T29. Production readiness (Status: Built, not yet tested)
Built in M6: health check, settings check, error pages, error webhook, security headers, public-link rate limits, route guard test, load-check script, runbook and checklist (`docs/production-checklist.md`, `docs/runbook.md`). Domain, hosting, backups, monitors and Sentry need your own accounts.
- T29.1 Final server decision (Mumbai server or Vercel Pro with static IPs).
- T29.2 Your own domain and HTTPS.
- T29.3 Automated database backups and a restore tested on a spare database.
- T29.4 Error tracking and uptime alerts.
- T29.5 Scheduler running reliably (`/api/cron` every minute or the worker) with a visible health check (exists in Settings).
- T29.6 Load check with realistic data (500 candidates, 50 clients).
- T29.7 Security pass: roles, tenant isolation, file access, rate limits; fix what it finds.
- T29.8 Support and runbook: how to restore, rotate keys, and reset a user.

**Done when:** a restore from last night's backup works, and an alert reaches you when the site is down.

---

## M7. Candidate-facing links

### T40. Job link with an Apply button (Status: Built, not yet tested)
- T40.1 "Job link" card on a requisition: choose what the page shows (role, location, experience, skills, openings, the approved JD), whether the client's name is shown (hidden by default), and an optional expiry. Make, change, regenerate (the old address stops working) or turn off.
- T40.2 "Copy link" in one click, and "Send" by WhatsApp and/or email (new template `job_link_shared`, new email notice `job_link`).
- T40.3 Public page at `/j/<secret>`: no login, contact details always masked, links removed, client name hidden unless ticked, an Apply button. Views are counted once per visitor per half hour; applications are counted per link.
- T40.4 Apply form: name, phone, email, current company, notice period, expected pay, resume (PDF or Word, up to 10 MB, checked by its first bytes, kept private), and a consent tick recorded with the time and the wording version.
- T40.5 An application creates or matches a person in the candidate pool (new people get "Online form" consent with the time) and puts the resume in "Resumes waiting for review", with what the person typed filled in. It never makes a profile and never reaches the client by itself.
- T40.6 Per-address rate limit (20 uploads and submissions an hour), a hidden honeypot field, a confirmation page, and an "Applications through the job link" list on the requisition (source: Job link) with where each one stands.
- Switch: `job_links` (Settings, per client, under the requisition tracker).

Built notes: the link's secret is stored as a hash for opening the page, and also sealed with `ENCRYPTION_KEY` (or `SESSION_SECRET` when that is not set) so staff can copy the same link again. Nothing in the database can open the page by itself. A person already in the pool is matched but never changed by a public form; a match on someone marked do-not-submit is kept as a "held" application with no file and no review row. Scanned resumes are not sent to the outside scan reader from this form (an anonymous visitor must not spend the OCR budget): the consultant fills those in by hand. A resume uploaded but never submitted is left in storage (no listing exists to find it); see the report notes.

**Done when:** a consultant makes a link, copies it, a candidate opens it without logging in and applies, and the resume appears in the review queue with the typed details filled in.

---

## M8. Owner console

### T45. Owner console: customers, payments and Razorpay auto-debit (Status: Built, not yet tested)
- T45.1 Owner area at `/owner` (its own layout, not inside `/app`). Only an admin whose sign-in email is in `PLATFORM_ADMIN_EMAILS` (the same list that edits the compliance rules) can open it; everyone else, including a customer's admin, sees the ordinary "not found" page. Every page and every server action checks the list again. An "Owner" tab shows in `/app` for the owner only.
- T45.2 Customer list: name, plan, status (Active or Paused), users, clients, created, last sign-in, paid-until and payment state (Paid, Payment due, Overdue, No payment yet). The demo consultancy is left out (the list says how many demo accounts exist). A detail page per customer.
- T45.3 Add a customer: consultancy name, plan, first admin's name and email, optional billing email. Uses the normal invitation (`issueInvite`), so no password passes through; the one-time link is shown once for the owner to send.
- T45.4 Change plan (Starter, Growth, Pro). A live Razorpay auto-debit moves to the new amount from its next cycle; if Razorpay refuses, nothing changes and the message says why.
- T45.5 Pause and switch back on. A paused consultancy's people cannot sign in or use `/app` and `/portal` (they land on an "account paused" page), its public links (shared letters, invoices, reports, share packs, job links, interview and offer pages, document requests, leave and policy links, invitations) show the same page, and all data is kept. Never automatic. The owner's own account and the demo cannot be paused.
- T45.6 Payment ledger per customer: entries by hand (amount, date, UPI, bank or Razorpay, reference, period covered) that move paid-until forward, and the auto-debit charges, including failed ones.
- T45.7 Late payment: from the first day past paid-until the customer's own admins see a banner in `/app`; after 7 days (one constant, `BILLING_GRACE_DAYS`) they count as Overdue on the owner list. Nothing is paused unless the owner does it.
- T45.8 Auto-debit with Razorpay Subscriptions (UPI AutoPay and card e-mandate): one Razorpay plan per Banyanroot plan (Starter 999, Growth 2,499, Pro 4,999 rupees a month, from `docs/pricing.md`, GST not added), made on first use. "Set up auto-debit" makes the subscription and shows Razorpay's hosted authorisation link to send the customer. "Cancel auto-debit" stops future charges. Card and UPI details never reach Banyanroot. With no Razorpay keys the page says "Razorpay not set up" and the manual ledger keeps working.
- T45.9 Billing webhook `/api/razorpay/billing-webhook` with its own secret (`RAZORPAY_BILLING_WEBHOOK_SECRET`; not the payment-link webhook). Signature checked before the body is read; each event id and each payment id is applied once. Charged: ledger row and paid-until moves on. Halted: overdue. Cancelled: overdue unless the paid period is still running. Failed payment: a failed row in the ledger. Authenticated, activated, pending: shown on the customer.
- T45.10 Every owner action is written to the audit log of the customer it touches (`owner.*`).
- Schema: migration `20261222000000_owner_console` (additive: `Consultancy.status, pausedAt, pausedReason, paidUntil, overdueSince, billingEmail`; new tables `BillingPayment`, `BillingSubscription`, `BillingRazorpayPlan`, `BillingEvent`). Not yet applied to the live database.
- New settings: `RAZORPAY_BILLING_WEBHOOK_SECRET` (and the existing `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`); `npm run env:check` warns when auto-debit keys are set without it.

Built notes: the Razorpay amount is the list price without GST; add GST on your own invoice, or change `PLAN_PRICE_PAISE` in `src/lib/owner/rules.ts` (the price is part of the Razorpay plan, so a changed price makes a new plan). A paused consultancy's background reminders and public form submissions (not the pages) are not stopped by T45. Live charging has not been tried: no Razorpay keys were available when this was built; test mode first.

**Done when:** the owner adds a customer and sends the invitation link, records a payment by hand and sees paid-until move, pauses the customer (their admin can no longer sign in, their public links show the paused page), switches them back on, and in Razorpay test mode an auto-debit authorised from the hosted link is charged and shows in the ledger.

---

## Later (not in this plan yet)
- T41. Contract staffing: deployment, daily attendance, per-head billing (W10).
- T42. Payroll integrations (SaachiHRMS, INDPayroll, greytHR, Tally); blocked on vendor API access.
- T43. Regional languages on employee-facing screens.
- T44. AI compliance assistant and a self-hosted resume reader.

## Decisions needed from you
1. **Email provider** (T3.1): Resend, Amazon SES, or the consultancy's own SMTP.
2. **PDF approach** (T4): generated on the server, so no extra tool for you to learn.
3. **Leave scope** (T16): keep it basic as written, or drop it from this round.
4. **F&F rules** (T17.4): who signs off the gratuity and notice rules, since they differ by state and company policy.
5. **Policy wording** (T18): a lawyer or CA should review templates before clients see them.
