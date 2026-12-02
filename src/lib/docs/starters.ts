// The starter set (T4.2). These are plain, conventional wordings to build on, not legal advice: have a lawyer or your
// company secretary review them before they go to a client. Each is a normal template once added, and can be edited.
import type { DocKind } from "@prisma/client";

export interface Starter { kind: DocKind; name: string; title: string; body: string }

const HEAD = `{{#if letter.refNo}}
>> Ref: {{letter.refNo}}
{{/if}}
>> Date: {{letter.date}}`;

const SIGN = `Yours sincerely,

[[signature]]`;

export const STARTERS: readonly Starter[] = [
  {
    kind: "OFFER",
    name: "Offer letter",
    title: "Offer of Employment",
    body: `${HEAD}

**{{candidate.name}}**
{{candidate.address}}

Dear {{candidate.name}},

On behalf of **{{client.name}}**, we are pleased to offer you the position of **{{offer.designation}}**. The main terms of this offer are below.

| Term | Details |
|---|---|
| Designation | {{offer.designation}} |
{{#if offer.department}}
| Department | {{offer.department}} |
{{/if}}
{{#if offer.location}}
| Work location | {{offer.location}} |
{{/if}}
{{#if offer.reportingTo}}
| Reports to | {{offer.reportingTo}} |
{{/if}}
| Annual cost to company (CTC) | {{offer.ctc}} ({{offer.ctc | words}}) |
| Date of joining | {{offer.joiningDate}} |
{{#if offer.probationMonths}}
| Probation | {{offer.probationMonths}} months |
{{/if}}
{{#if offer.noticeDays}}
| Notice period | {{offer.noticeDays}} days |
{{/if}}

A detailed appointment letter with the full terms and the break-up of your CTC will be issued on joining.

{{#if offer.validTill}}
This offer is valid until **{{offer.validTill}}**. Please sign and return a copy of this letter to confirm your acceptance by that date.
{{/if}}
{{#unless offer.validTill}}
Please sign and return a copy of this letter to confirm your acceptance.
{{/if}}

This offer depends on satisfactory verification of your documents, references and background details, and on you producing proof of your relieving from your current employer.

We look forward to you joining us.

${SIGN}

---

**Acceptance**

I accept the offer on the terms above.

Name: {{candidate.name}}

Signature: ______________________      Date: ______________`,
  },
  {
    kind: "APPOINTMENT",
    name: "Appointment letter",
    title: "Letter of Appointment",
    body: `${HEAD}

**{{employee.name}}**
Employee ID: {{employee.id}}

Dear {{employee.name}},

With reference to your acceptance of our offer, we are pleased to appoint you as **{{employee.designation}}** with **{{client.name}}** with effect from **{{employee.joiningDate}}**.

## Terms of appointment

1. **Remuneration.** Your annual cost to company (CTC) is {{offer.ctc}} ({{offer.ctc | words}}), payable monthly after statutory deductions. The break-up is in the annexure.
2. **Probation.** You will be on probation for {{offer.probationMonths}} months from the date of joining. The company may confirm, extend or end your probation in writing.
3. **Notice period.** After confirmation, either side may end this employment by giving {{offer.noticeDays}} days' written notice, or pay in lieu of notice.
4. **Duties.** You will carry out the duties of your role and any reasonable work given to you by your reporting manager, and follow the company's policies as issued from time to time.
5. **Confidentiality.** You will keep the company's and its clients' information confidential during and after your employment.
6. **Statutory benefits.** Provident fund, ESI and other statutory benefits apply as the law provides.
7. **Conduct.** Serious misconduct or breach of company policy may lead to disciplinary action, up to termination.

Please sign the duplicate copy of this letter to accept these terms.

${SIGN}

---

I have read and accept the terms of this appointment.

Name: {{employee.name}}

Signature: ______________________      Date: ______________`,
  },
  {
    kind: "EXPERIENCE",
    name: "Experience certificate",
    title: "Experience Certificate",
    body: `${HEAD}

**To whom it may concern**

This is to certify that **{{employee.name}}** was employed with **{{client.name}}** as **{{employee.designation}}** from **{{employee.joiningDate}}** to **{{employee.lastWorkingDate}}**.

{{#if employee.id}}
Employee ID: {{employee.id}}
{{/if}}
{{#if employee.department}}
Department: {{employee.department}}
{{/if}}

During this period we found {{employee.name}} to be sincere and hardworking, and the conduct was satisfactory.

We wish {{employee.name}} every success in the future.

${SIGN}`,
  },
  {
    kind: "RELIEVING",
    name: "Relieving letter",
    title: "Relieving Letter",
    body: `${HEAD}

**{{employee.name}}**
Employee ID: {{employee.id}}

Dear {{employee.name}},

This refers to your resignation dated **{{employee.resignationDate}}**, which has been accepted by **{{client.name}}**.

You are relieved from your duties as **{{employee.designation}}** at the close of business on **{{employee.lastWorkingDate}}**.

Your full and final settlement will be processed as per company policy and communicated separately. Please return all company property, documents and access in your possession, if you have not already done so.

We thank you for your contribution and wish you well.

${SIGN}`,
  },
  {
    kind: "WARNING",
    name: "Warning letter",
    title: "Warning Letter",
    body: `${HEAD}

**{{employee.name}}**
Employee ID: {{employee.id}}
{{employee.designation}}

Dear {{employee.name}},

**Subject: Warning**

It has been brought to our notice that:

{{letter.reason}}

This is not in line with the standards expected of employees of **{{client.name}}**. You are warned to correct this behaviour with immediate effect. Any repeat may lead to further disciplinary action, including termination of your services.

You may submit a written explanation to your reporting manager within 3 working days of receiving this letter.

${SIGN}

---

Received by: {{employee.name}}

Signature: ______________________      Date: ______________`,
  },
  {
    kind: "INCREMENT",
    name: "Salary revision letter",
    title: "Salary Revision Letter",
    body: `${HEAD}

**{{employee.name}}**
Employee ID: {{employee.id}}
{{employee.designation}}

Dear {{employee.name}},

We are pleased to inform you that, in recognition of your performance, your compensation has been revised with effect from **{{letter.effectiveDate}}**.

| | Annual CTC |
|---|---|
| Current | {{employee.oldCtc}} |
| Revised | {{employee.newCtc}} |

Revised annual CTC in words: {{employee.newCtc | words}}.

All other terms and conditions of your employment stay the same. This revision is confidential and is for you alone.

Congratulations, and we look forward to your continued contribution.

${SIGN}`,
  },
];

export const KIND_LABEL: Record<DocKind, string> = {
  OFFER: "Offer letter",
  APPOINTMENT: "Appointment letter",
  EXPERIENCE: "Experience certificate",
  RELIEVING: "Relieving letter",
  WARNING: "Warning letter",
  INCREMENT: "Salary revision letter",
  OTHER: "Other",
};
