# Change log (live site, December 2026)

Newest first. Each line says what changed for a user; the commit is in git history.

## 16 Dec 2026
- **Archive a client.** The plan limit now counts only clients in use, so prospects that never became clients no longer hold a place. An admin can **Archive** a client from its page (refused while it has open or on-hold requisitions) and **Restore** it later (refused if the plan is full). Archived clients are hidden from the Clients list (see them under "Archived (n)"), their portal logins stop working with a clear message, and nothing is deleted. No database change: it uses the existing `active` field.

## 14 Dec 2026
- **The demo has its own page, `/demologin`.** It shows the demo sign-in (`demo@banyanroot.in`, password `demo@123`) and the one-click Admin, Consultant and Client buttons. The main sign-in page no longer shows the demo. The demo is switched off, and `/demologin` is not found, whenever `DEMO_MODE` is off.

- **Demo credentials moved off the public page, and the demo asks who you want to be.** `/demologin` no longer shows the email and password; the owner console has a "Demo login" card with them. After signing in with the one demo login you pick Admin, Consultant or Client; a "Switch user" button in the demo banner brings the choice back. The open one-click buttons are gone.

- **Loading animation: removed the black square around the logo.** The wrapper was called `ring`, which is also a built-in Tailwind class that draws a 1px black outline. Renamed it.

## 13 Dec 2026
- **Offer letters can go straight to the candidate.** After the letter is made, the main button is "Send the offer to the candidate now" (for when the client has already chosen the person). "Ask the client to approve the letter first" stays as the second button. A skipped approval is recorded with who did it.
- **Offer approval is one flow:** "Send to the client for approval" now also puts a request in the client's Approvals list. Answering it there, or on the requisition page, updates the offer and closes the request. Withdrawing the offer cancels it. The staff inbox no longer gets the same "approved" alert twice. The Offers page has a "Next step" column linking to where each offer is acted on.
- **Offers:** a sent offer has a "Mark the offer as accepted" control (phone, WhatsApp, email or in person) for candidates who did not use the emailed link. The stage buttons no longer show "Joined"; it is recorded from the accepted offer ("Mark as joined" under the candidate), which creates the placement and fee invoice.
- **Add and edit candidate:** a phone number or an email (at least one) is now required, so every person can be reached and checked for duplicates.
- **Owner console:** adding a customer emails the first admin an invitation (the copyable link is still shown). A second customer with the same admin email is refused. A customer nobody has used can be deleted (type its name to confirm); used accounts are paused instead. New customers get the starter letter templates. "Send test alert" checks the error-alert webhook.
- **Job descriptions:** a PDF or Word (.docx) file can be uploaded instead of pasting text. Links and contact details are hidden the same way.
- **Stage "Joined":** can no longer be set with a stage button. It is recorded from an accepted offer, which also creates the placement and the fee invoice.
- **Forms keep what was typed after an error:** add client, schedule interview, offer times, create and edit offer, client review and bulk review.
- **Smaller:** the interview "tell everyone now" box starts unticked; the offer-letter error names the missing field in words; "Fee terms saved" confirmation; invoice status capitalised; new-requisition deadline has a minimum date.
- **Setup:** error alerts to Discord, email through Resend (domain verified), scheduler through cron-job.org. See \`production-checklist.md\`, "Live setup record".

## Earlier in December 2026
- QA rounds 1 to 3 fixes: signed one-time banner messages (a forged message in the address is dropped), login throttling, 4 MB upload check with a clear message, grouped navigation, jump bar and overdue badges, GSTIN and TAN checks, global search over the candidate pool, client raise-requisition form, reason needed to reject, past deadlines refused, in-page confirm step on "Submit anyway", match tie-breaks.
- Hosting moved to one Vercel project; old deployments cleared to free storage.
