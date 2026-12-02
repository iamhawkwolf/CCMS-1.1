# Demo script: a consultancy running several clients (about 10 minutes)

Live at https://banayanroot.vercel.app. Sign in with **Explore as Admin** (one click). Sample resumes to upload are in `docs/demo-resumes/` (Anita Sharma, Rahul Verma, Meera Nair; each has a phone number, email, home address and LinkedIn link in it, on purpose).

## Before you start (2 minutes, once)
1. Open the site, sign in as Admin, click **Reset demo data** (top banner) so the sample clients and requisitions are fresh.
2. Settings, Account: upload your consultancy **logo** and pick a brand colour. The logo and colour then appear on the shared page and on every profile PDF.

## 1. One consultancy, many clients (Dashboard)
- The dashboard shows **Hiring across your clients**: Acme Textiles, Bluewave Pharma, Greenfield Foods and Zenith Logistics, each with its open requisitions and how many candidates sit at Submitted, Shortlisted, Interview, Offered and Joined.
- Point at the badges: "Waiting Nd" (days a client has had profiles without answering) and "Overdue" (past the requisition deadline). The top badge counts profiles waiting on clients and links to **Waiting on client**.

## 2. Client onboarding
- Clients, **Add client**: name, GSTIN, state, contacts. Then assign a consultant (admins only). Consultants see only the clients assigned to them (try **Explore as Consultant**).

## 3. Track requisitions
- Requisitions lists every role across clients; open one for the stage bar, activity trail, interviews and offers.
- **Waiting on client** is the chase list: who has been sitting on profiles the longest.

## 4. Upload a resume, mask it, share it (the main moment)
1. Open a requisition (for example Greenfield Foods, Payroll Specialist), pick **Upload and read**, choose `Anita-Sharma-Resume.pdf`.
2. It is read automatically: name, skills, experience, employers and education are filled in. **Phone and email are captured for you only** and never reach the client.
3. Fill in current company, location, notice and expected CTC, then **Submit to client**.
4. Tick her and click **Review and share the ticked**. This is exactly what the client will see. In the pitch box type a line containing a phone number and email: they turn into `[hidden]`.
5. **Preview branded PDF**: your letterhead on top, your name across every page as a diagonal watermark, no contact details, original resume never attached.
6. **Create the pack and send**. The link appears under "Shared with the client".

## 5. The client's side
- Open the link in a private window (no login): masked sheets with the watermark, **Download this profile (PDF)**, and Shortlist / Request interview / Reject buttons. Every open is tracked (you can see views per pack).
- Or **Explore as Client**: the portal lists the client's own requisitions only, with the same masked sheets and PDF download. Shortlist someone, then go back to the admin tab: the stage moved and the dashboard counts changed.

## 6. After the shortlist
Interviews (schedule, feedback), Offers (letter, accept/decline by link), Placements and Invoices; once someone joins, Onboarding and the HR modules carry on from the same record.

## If something goes wrong
- A page looks old: hard refresh. Data looks odd: **Reset demo data** and start again.
- Nothing is ever emailed or WhatsApped from the demo account.
