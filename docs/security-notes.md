# Security notes for T5 to T7

What was checked and built in for requisitions (T5), the candidate pool (T6) and resume intake (T7), and what is still open. Written 2 Dec 2026. This is a record for the owner, not a certification: nothing here has been run against a live database or tested by a third party.

## Who can see what
- Every staff page and action starts from `requireStaff`, `requireCan` or `requireAdmin`, and every query on client data starts from `clientScope` or `getClientFor` (consultants see only assigned clients). New actions: `requisitions.manage`, `candidates.manage` (both admin and consultant); storage connections, "keep corrections" and deleting a candidate's files are admin only.
- The **candidate pool is shared by all staff** of one consultancy (that is what a pool is for). A candidate's *history* (requisition, client, stage) is client data, so a consultant only sees entries for assigned clients and a count of the rest.
- A form can name an id (a requisition, an upload, a candidate, a connection, a saved view). Each is looked up together with the consultancy (and the requisition or user where it applies), so a forged id finds nothing.
- Client users have no access to any of the new pages or routes.

## Files and secrets
- Original resumes are private: stored by key, opened only through `/api/resume/<profile>` for staff, with an audit entry. New: the file's SHA-256 is recorded when it arrives and checked when it is opened, so a swapped or damaged file is refused (and audited) instead of handed out.
- Browser uploads go straight to storage, but only with a short-lived token that is issued after checking the person, the requisition (open, in scope) and the file name (this consultancy's folder, a random id, `.pdf` or `.docx`), with a 10 MB cap. Files are checked by their first bytes when read, and deleted if they are not a PDF or Word file.
- A client's storage keys are encrypted with AES-256-GCM using `ENCRYPTION_KEY` (kept outside the database). They are decrypted only on the server for a request, never sent to a page, and never logged. Changing the key makes them unreadable until re-entered.
- The server connects to a client-supplied address, so: https only, no credentials in the address, no localhost, private, link-local or metadata addresses, the name is resolved first and refused if any answer is private, and redirects are never followed. Requests are read-only (list and get) and limited to the connected folder.
- Scan reading (OCR) sends page images to Anthropic and is **off unless the server sets it**. Resumes from a client's own storage are never sent, whatever is set.
- Corrections kept "as examples" never include names, phone numbers or emails, and only when an admin switched it on.

## Personal data kept only as long as needed
- Imported sheets: the rows are deleted as soon as the import runs; the report of skipped rows is kept at most 30 days; sheets nobody finished are deleted after 30 days.
- Resumes read but never submitted are deleted (file and row) after 30 days.
- A candidate's original resume files can be deleted on request (admin).

## Tampering and forgery
- Server actions use Next.js's built-in same-origin check. The two route handlers that change something (`/api/resume/upload`) also check the `Origin` header against the host and `APP_URL`.
- Hidden form fields that carry a filter or an id (saved views, upload id, mapping choices) are re-parsed on the server against a whitelist; unknown values are dropped.
- Links people type in (the resume link) must be `http://` or `https://`; the client portal also checks before showing one, so a `javascript:` link cannot run.
- CSV files the app writes (the import report) defuse leading `=`, `+`, `-`, `@` so a spreadsheet does not run a name as a formula.
- Response headers on every page: `X-Content-Type-Options: nosniff`, `X-Frame-Options: SAMEORIGIN`, `Referrer-Policy`, `Permissions-Policy`, `Strict-Transport-Security`.

## T8: links people open without signing in
- A shared-pack link is `<pack id>.<signature>`: an HMAC of the purpose and the id with `SESSION_SECRET`. It cannot be edited to open another pack or reused for another purpose, nothing secret is stored in the database, and it stops working when withdrawn, expired, or when the client's tracker is switched off. Changing `SESSION_SECRET` ends every link at once.
- What the link shows is built from an allow-list (name, a few facts, skills, education, employers, the consultant's pitch). There is no phone, email, address, link, or reference to the original resume, and a test pins the exact list of fields. Free text is cleaned of contact details when saved and when shown. In blind mode names, employers and mentions of them are removed too.
- The portal uses the same sheets, so a client user sees nothing a link visitor cannot. The old "View resume" link in the portal was removed.
- Visitors are counted by a short tag made from the address (not the address). Opening the same thing again within five minutes is not counted twice.
- A client acting from a link can only shortlist, reject or ask for an interview, on a candidate in that pack, with a comment of up to 500 characters. The action is recorded as "Client (shared link)".
- The signed link sits in the outbox row until the message is sent; the cleanup job then wipes it from rows older than three days.

## T9: client review
- One function (`reviewAsClient`) handles every client decision, from the portal, in bulk, or from a link. It only touches profiles of that client in that consultancy (and that requisition), so a forged id changes nothing. A reject needs a reason from a fixed list.
- A candidate's stage is changed with a "still in the stage I read" condition, so two clicks at once cannot both succeed.
- Comments: internal notes are refused when the author is a client, and are removed from the portal's query itself (not hidden on the page). Comment text is shown as plain text.

## T10: interviews
- The candidate's and panel's page (`/i/<link>`) and calendar file use a signed token for that interview only. They show the role, time, how to join and nothing else: no contact details, no other candidate, and no client name when blind mode is on. The video link is shown only while the interview is scheduled.
- Booking is claimed with "still free" conditions on the slot and the interview, so two people (or one double click) cannot both book a time. A time that has passed cannot be booked.
- Every staff action checks that the requisition is one the person may work on and that the candidate or interview is on THAT requisition. A client user can only offer times and give feedback on their own client's candidates.
- Panel and video links are validated (emails; https only). The calendar file removes line breaks from anything a person typed, so a title cannot add lines to it.
- Reminder messages carry the signed link in the outbox until sent; the cleanup job wipes it.

## T11: offers
- The candidate's offer page and letter use a signed token for that offer only. An offer that is still a draft, with the client, or approved but not sent cannot be opened by its link. The letter opens only once the offer has been sent.
- The status moves only along the paths in `offer/rules.ts` and each move is claimed with a "still in the status I read" condition, so the client's approval and the candidate's answer cannot both win. A candidate cannot answer after the last day.
- Approval is the client's: a client user can only approve or ask for changes on an offer for their own client's candidate that is waiting on them. Staff cannot send an offer that is not approved.
- The client is shown the offer's figures, not the letter (it holds the candidate's address).
- Joining and leaving are recorded once each (claimed with a condition), and a replacement requisition is opened only for a departure inside the guarantee.

## T12: fees and credit notes
- Fee terms and credit notes are admin-only (`fees.manage`). A credit note can only be raised against an issued invoice at a client the person can see, and never for more than what is left of its subtotal.
- The fee invoice is claimed inside the transaction that creates it, so two joins recorded together, or a retry, make one invoice. Invoice numbers come from the same atomic counter as every other invoice.
- Money is integer paise throughout; GST is computed by the existing `computeGst`.

## Open items (not done)
- A link visitor can act without being identified (the optional name they type is not verified). Anyone who has the link can shortlist or reject until it is withdrawn.
- **No Content-Security-Policy yet.** A strict one needs nonces for Next.js's inline scripts and should be tried on a staging copy first.
- **Files uploaded straight to storage but never read** (the browser closed mid-way) stay in the private store: the storage interface has no "list", so a sweep needs one added.
- **Rate limits** exist for sign-in and password reset only. Uploads, imports and searches are bounded by size and row caps, not by how often they are called.
- **A resume is parsed on our server.** A hostile PDF or Word file could try to use a lot of time or memory; the 10 MB cap helps, but there is no separate worker or time limit for the reader.
- **DNS rebinding** is reduced (the address is resolved and checked just before the request) but not eliminated: a name can still change between the check and the connection.
- **The audit log** is written by the app and can be edited by anyone with database access; it is not tamper-proof against an administrator of the database.
- The SigV4 signer is checked against AWS's published examples, but has not been run against a real bucket.
