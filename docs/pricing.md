# Banyanroot pricing and how to quote it

Written 3 Dec 2026. All rupee figures exclude GST (18% is added on every invoice). Prices marked **proposed** are my recommendation and need your yes; the three plan prices and their client and team limits already exist in the app (`src/lib/features/registry.ts`, shown on Settings).

## 1. The idea in one line

**Every plan gets the whole platform. You charge for the size of the consultancy: how many clients it manages and how many people use it.**

Why this fits every kind of buyer:
- A new consultancy with no clients pays almost nothing and has no feature it is locked out of, so there is nothing to "upgrade for" except growth.
- A bigger consultancy or chain pays more because it has more clients and more staff, which is also when the product earns the most for them. Nobody pays for features they cannot use.
- It is easy to explain on a call: "how many clients, how many people?" Two numbers give the price.

## 2. The plans

| | Starter | Growth | Pro | Enterprise (chains) |
|---|---|---|---|---|
| For | New consultancy, 0 to 5 clients, one person | Established, up to 25 clients, a small team | Larger firm, any number of clients, a full team | 25+ users, several branches, special terms |
| Per month | **₹999** | **₹2,499** | **₹4,999** | Quote (section 4) |
| Per year (pay 10 months, get 12) | ₹9,990 | ₹24,990 | ₹49,990 | Quote |
| Clients | up to 5 | up to 25 | unlimited | unlimited |
| Team members | 1 | 3 | 10 included (**proposed**; the app currently says unlimited) | per quote |
| Extra team member | not available, move up a plan | ₹399 a month each (**proposed**) | ₹399 a month each beyond 10 (**proposed**) | volume rates |
| Guided setup (one time, optional, **proposed**) | free, self-serve | ₹4,999 | ₹14,999 | quoted |
| Support | email | email | email, priority | named contact |

The price steps are set so growing is never punished: a Growth firm that adds seven people would pay ₹2,499 + 7 × ₹399 = ₹5,292, which is more than Pro, so Pro becomes the obvious move.

### What "guided setup" means (so you only promise what you will do)
We enter their first clients, contacts and compliance registrations for them (up to 15 on Growth, up to 50 on Pro), set their logo, colour and letter templates, and give one 60-minute training call to their team. The app has no bulk import yet, so this is manual work on your side; price it as your time.

### Starting from zero clients (**proposed**)
A consultancy with no clients should not pay before it earns. Offer **the first 2 months of Starter free**, then ₹999 a month. If they sign up annually that is the same thing as "pay 10 months, get 12". No new plan or code is needed; you simply do not invoice the first two months.

### Pass-through costs (so margins stay clean)
- **WhatsApp messages** (when WhatsApp is live): Meta's own charges at cost, shown as a separate line. Not live yet.
- **Email**: included. Not live yet (email is only logged today).
- **Storage**: included at fair use. Quote separately if a client uploads tens of GB.
- **Taxes**: GST 18% on top.

## 3. Quote in five steps (about two minutes on a call)

1. **Clients.** "How many clients do you serve today, and in a year?" Pick the plan that covers the 12-month number: 5 or fewer is Starter, up to 25 is Growth, more is Pro.
2. **People.** "How many of your team will log in?" Compare with the plan's included team members. Add ₹399 for each extra on Growth or Pro. If that makes Growth cost more than Pro, quote Pro.
3. **Term.** Monthly, or annual (10 months charged). Say the annual figure out loud, it is the one people choose.
4. **Setup.** Add guided setup only if they ask for help getting started.
5. **GST.** Add 18% and quote the all-in figure too.

Worked examples (every figure is rounded to the rupee):

| Who | Plan and term | Subscription | Setup | Subtotal | GST 18% | **Total, first year** |
|---|---|---|---|---|---|---|
| A. New recruiter, no clients, just them | Starter, first 2 months free | ₹9,990 (10 paid months) | none | ₹9,990 | ₹1,798 | **₹11,788** |
| B. Established firm, 12 clients, 3 users | Growth, annual | ₹24,990 | ₹4,999 | ₹29,989 | ₹5,398 | **₹35,387** |
| C. Larger firm, 40 clients, 8 users | Pro, annual | ₹49,990 | ₹14,999 | ₹64,989 | ₹11,698 | **₹76,687** |
| D. Chain, 40 users, many clients | Enterprise, annual | ₹1,39,690 | quoted | ₹1,39,690 | ₹25,144 | **₹1,64,834** plus setup |

Year two is the subscription plus GST only.

## 4. Quoting a chain (Enterprise)

Start from the Pro price and add seats at volume rates (**proposed**):

> Monthly price = ₹4,999 (covers the first 10 users) + ₹299 for each user from the 11th to the 50th + ₹199 for each user from the 51st.

| Users | Monthly | Per user |
|---|---|---|
| 10 | ₹4,999 | ₹500 |
| 25 | ₹9,484 | ₹379 |
| 40 | ₹13,969 | ₹349 |
| 100 | ₹26,909 | ₹269 |

Then add: guided setup and training as a quoted one-time fee, and (if they want it) a yearly prepayment. Annual prepay is again 10 months for 12.

Be honest with a chain about what the app does not do yet: **each branch is a separate account today**, and there is no head-office view that rolls up several branches (see T36 in the build plan). If they need that, say it is planned and does not exist yet; do not promise a date.

## 5. Discounts you can give (keep it to these)

| Lever | What | Rule |
|---|---|---|
| Annual | 2 months free | always available |
| First two months free | Starter, zero clients | new consultancies only |
| Founding partners | 40% off for 12 months, price then locked for 24 months | the first 10 consultancies only, in return for a short testimonial and honest feedback |
| Referral | one free month for both sides | when the new firm is still a customer after 60 days |

Keep total discount to 30% or less outside the founding offer. Never go below ₹799 a month for Starter. Never discount the seat price; move them to a plan instead.

## 6. Why these numbers (the answer to "is it too expensive?")

- **Anchor to their income.** Recruitment firms commonly charge 8.33% to 15% of the candidate's annual pay. On a ₹6,00,000 role at 8.33% that is about ₹50,000 for one placement, which pays for a whole year of Pro (₹49,990) on its own. Compliance clients pay a monthly retainer on top.
- **Anchor to their time.** The tool saves the chasing, the masking of resumes, the monthly filing reminders and the invoice work. One saved hour a day is worth more than ₹999 a month.
- **Against Excel and WhatsApp.** It is free and it leaks: contact numbers reach clients, nobody sees which client has sat on profiles for ten days, filings get missed. The product's whole job is to stop that.

## 7. Does it cover its costs? (estimate, confirm at launch)

- Running it for real needs a paid hosting plan and a paid database plan (the demo runs on free tiers; Vercel's free plan is for non-commercial use). My estimate is roughly **₹4,000 to ₹6,000 a month fixed**, plus a few hundred rupees a month per consultancy for storage and database use. Check the real invoices at launch and replace this line with them.
- At about ₹5,000 fixed, break-even is around **five Starter customers, or two Pro customers**. Everything after is margin, less your own time and support.
- Pricing per size keeps it healthy: heavy users (many clients, many staff, many documents) are exactly the ones paying the most.

## 8. What you can say is in the product today, and what you cannot

Safe to say (built and shown in the demo): requisitions with department, JD, budget, skills and notice; resume upload with name, skills, experience and work history read automatically; match percentage against the requisition; masked, watermarked profiles shared by link; client portal with shortlist and reject; interviews; offers; placement fee to GST invoice; recruiter performance; PF, ESI, PT, TDS and LWF calendar; onboarding, staff profiles, document vault, leave and holidays, exit and full and final, policies and handbook.

Do **not** promise yet: WhatsApp or email messages actually going out (the demo only logs them), online payment links, the monthly branded report, time tracking and timers, bulk import, search and export, payroll integrations, a head-office view across branches, data stored in India (the demo database is in Singapore), or a DPDP certificate (the privacy work, T28, is not started).

## 9. Decisions for you

1. Approve the prices in section 2, or change them. (The three plan prices already exist in the app.)
2. Approve the Pro "10 team members included" and ₹399 extra seat. Today the app lets Pro have any number of users, so this is a billing rule only until T35 is built.
3. Approve "first 2 months free" for zero-client consultancies and the founding-partner offer (the brochure carries no prices or offers; quote these yourself).
4. Decide who your first 10 founding partners are.
