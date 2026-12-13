# Banyanroot: what changed since your last test (13 Dec 2026)

App: https://app.banyanroot.in. Everything below is live. Where a fix needs a real account (not the demo), it says so.

## From your round 3, 4, 5 and 6 reports

| # | Your finding | What changed | How to check |
|---|---|---|---|
| 1 | Scheduler not running | A scheduler now calls the app every minute. | Settings, Automation says "Running"; jobs show today's date. |
| 2 | "Joined" set without an accepted offer | The "Joined" stage button is removed. A candidate becomes Joined only from an accepted offer ("Mark as joined" in the offer under the candidate). That also creates the placement and the draft fee invoice. If the server is asked anyway, it refuses with a clear message. | Requisition page: no "Joined" button, a note says where to record it. |
| 3 | No way to mark an offer accepted | A sent offer has "Candidate said yes by (phone, WhatsApp, email, in person)" and "Mark the offer as accepted". Then "Mark as joined". | Send an offer, then use the control. |
| 4 | "Send to the client for approval" made no request | It now puts a request in the client's Approvals list ("Offer letter for <name>, <role>"). Approving or asking for changes there, or on the requisition page in the portal, updates the offer and closes the request. Withdrawing the offer cancels the request. | Staff: send for approval. Client: Approvals shows it; approve; the offer reads "Approved by the client". |
| 5 | Duplicate inbox alert ("Priya Sharma approved ...") | One alert now. | Approve any request; check the staff inbox. |
| 6 | Offer flow needs the client to approve first | New choice after the letter is made: **Send the offer to the candidate now** (when the client already chose the person) or **Ask the client to approve the letter first**. A skipped approval is recorded with the person's name. | Offer card on the requisition page. |
| 7 | Offers page has no action | New "Next step" column on each row, linking to where it is done ("Mark it accepted when the candidate says yes", "Record when they join"). | Offers page. |
| 8 | Interview "tell the candidate and panel" ticked by default | Unticked by default; the label says what it does. | Schedule an interview. |
| 9 | Letter error showed a raw key | Says "The letter needs more details: Candidate address. Fill it in under 'Edit the offer'". | Make a letter with no candidate address. |
| 10 | New account could not make offer letters until templates were added | New customers get the starter templates automatically. An account with none sees a one-click link. | Add a customer from the owner console. |
| 11 | Add candidate with no phone or email | A phone or an email (at least one) is now required, on add and edit. | Add a candidate with a name only. |
| 12 | Forms cleared after an error | Values and the error now stay on: Add client, schedule interview, offer times, create and edit offer, client review and bulk review. | Submit a wrong GSTIN, or an interview with no video link. |
| 13 | No confirmation after "Save fee terms" | Shows "Fee terms saved." | Client page, Placement fee. |
| 14 | Placement fee defaults unclear | The fee card and the first-client checklist step say fees are set for each client. | Client page. |
| 15 | Mobile menu was a sideways strip | A Menu button opens one list of every page under headings. | Phone width. |
| 16 | Invoice status in lowercase; no minimum deadline | Capitalised on the invoice page. New requisition deadline has a minimum date. | Invoice page; new requisition. |

## Also new (not from a report)
- **Job descriptions** can be uploaded as PDF or Word (.docx) as well as pasted. Links and contact details are hidden as before.
- **Owner console** (`/owner`): adding a customer emails the first admin an invitation (the copyable link stays); the same admin email cannot be used twice; a customer nobody has used can be deleted (type its name); "Send test alert" checks the error alerts.
- **Error alerts and email** are switched on (alerts to a Discord channel, email through Resend from no-reply@banyanroot.in).

## Please test with real accounts (the demo does not cover these)
1. Full offer path: draft, letter, **send now**, **mark accepted**, **mark as joined**. Check a placement and a draft fee invoice appear.
2. The same path with **ask the client to approve first**: client approves in the portal (Approvals), staff then send to the candidate.
3. Invitation email from the owner console, forgot-password email, client portal invitation.
4. Seat limits on the Starter plan (invite a second teammate).
5. WhatsApp: not switched on yet (waiting for template approval), so expect no messages.

## Known and left as is
- 12 states only (each state needs its own compliance rules).
- Bulk CSV or Excel import and résumé upload do not yet require a phone or an email.
