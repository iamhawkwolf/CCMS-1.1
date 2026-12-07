# Privacy and security (T28, T29)

What the system does about personal data, where the limits are, and what you must decide or arrange yourself. This is a working guide, not legal advice: have a lawyer or privacy adviser review the policy pages and the retention periods before you rely on them.

## What is built (T28)

| Need | Where | Notes |
|---|---|---|
| T28.1 Privacy policy and terms | `/privacy`, `/terms` (public) | Starting texts with `[square brackets]` for your company details, grievance officer and periods. Replace them before go-live. |
| T28.1 Consent line on upload links | Employee joining-document link (`/u/...`) | States who holds the data and why, links the policy. Candidate upload links belong to M2: use `consentLine()` from `src/lib/privacy/rules.ts` and `recordConsent()` from `src/lib/privacy/service.ts` there. |
| T28.2 Consent register | Settings > Privacy and data > Consent register | One row per person, purpose and wording version; uploading under the consent line records it. Admin can mark one withdrawn. |
| T28.3 Retention | Same page > Retention; daily job `retention` | Per consultancy: how many months to keep sent notices, unused resume uploads, rejected candidates and former employees. Notices and unused uploads are on by default; **deleting people is off until an admin switches it on**. |
| T28.4 Erase on request | Privacy and data > Erase or export | Candidate: profile, history, interviews, resume file, messages and consent rows deleted. Employee: personal details, documents (and their files), notes, document requests, background checks, leave links and messages removed; the row stays as "Former employee (erased)" with dates and pay history because payroll and filings refer to it; a linked candidate profile is deleted too. A log entry keeps only initials, the reason and counts. |
| T28.5 Export a person's data | Same page, "Download their data" | JSON of what is held. ID numbers show only their last four characters. Logged. |
| T28.6 Access log | Same page > Access log | Who downloaded resumes, vault and generated documents, revealed ID numbers, opened salary details, exported CSVs, exported or erased a person. Built from the existing audit trail. |
| T28.7 Encryption | `src/lib/crypto/secret.ts` | PAN, Aadhaar, bank account numbers and document-link tokens are stored AES-256-GCM encrypted with `ENCRYPTION_KEY`. Files are private (served only through the app after a permission check). |
| T28.8 No outside AI for own-storage clients | Privacy and data > Client storage; `assertExternalAiAllowed` | A client marked "own storage" is refused by the guard. Today nothing in the app calls an outside AI service; any feature added later **must** call `assertClientMayUseExternalAi(db, clientId)` before sending a client's data. Unknown values fail closed. |

## Key handling (T28.7)

- `ENCRYPTION_KEY`: 32 random bytes, `openssl rand -base64 32`. Set it in the server environment, never in the repo. **Keep a copy in your password manager: if it is lost, the encrypted ID and bank numbers cannot be read again.**
- Changing the key makes existing values unreadable (the screens show "Stored, cannot be read"). To rotate: set the new key, re-enter the values, or write a one-off script that decrypts with the old key and re-encrypts with the new one. There is no automatic rotation yet.
- `SESSION_SECRET` (16+ characters) signs sessions and unsubscribe links. Changing it signs everyone out.
- Database and file storage encryption at rest is the host's: Neon encrypts data at rest; Vercel Blob encrypts at rest; on your own server use an encrypted disk. Confirm this with your provider and keep it on record.

## What needs a decision from you

- The text of the policy and terms, the grievance officer, the response period you promise (30 days is common), and the retention periods. The defaults here (candidates 24 months, former employees 8 years) are suggestions.
- Whether consent for candidates is collected at the apply link (M2) or by the consultancy. Wire `recordConsent` there after the M2 merge.
- Who may use the Privacy screens: admins only (`privacy.manage`).

## What is not built

- Automatic erasure of files held by third parties (email provider logs, WhatsApp provider, backups). Backups age out on their own schedule; say so in your policy.
- Consent for client users (the portal): the kind exists in the register but nothing records it yet.
- Per-field access logging of every page view of salary; the log covers reveals, downloads, exports and the "view sensitive" action that already existed.
- Encryption key rotation tool.
