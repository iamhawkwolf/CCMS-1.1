import type { Metadata } from "next";
import { LegalPage } from "@/components/legal-page";

export const metadata: Metadata = { title: "Privacy policy" };

// A plain-language starting text for India's Digital Personal Data Protection Act, 2023. It must be reviewed by your own adviser and
// completed with your company details (marked in square brackets) before you go live. See docs/privacy-and-security.md.
export default function Privacy() {
  return (
    <LegalPage title="Privacy policy" updated="December 2026">
      <p>This policy explains what personal data Banyanroot and the HR consultancy that uses it (&ldquo;the consultancy&rdquo;) collect, why, how long we keep it, and what you can ask us to do. The consultancy decides why your data is used; Banyanroot processes it on the consultancy&rsquo;s behalf.</p>
      <h2 className="h-section">What we hold</h2>
      <ul className="list-disc pl-5">
        <li><strong>Candidates:</strong> name, contact details, current company, experience, pay expectations, the resume you sent, and the progress of your application.</li>
        <li><strong>Employees of client companies:</strong> name, contact details, date of birth, address, job and pay history, identity and bank details (PAN, Aadhaar, bank account), and the documents you upload for joining.</li>
        <li><strong>Client contacts and users:</strong> name, work email, phone, and what you do in the portal.</li>
        <li><strong>Technical data:</strong> sign-in records, the time and kind of sensitive records opened by staff, and delivery records of emails and WhatsApp messages.</li>
      </ul>
      <h2 className="h-section">Why</h2>
      <p>To run recruitment and HR services for the client company you work with or apply to, to meet legal duties (payroll, provident fund, labour law records), and to contact you about them. We do not sell personal data and we do not use it for advertising.</p>
      <h2 className="h-section">Who sees it</h2>
      <p>Staff of the consultancy who work for the relevant client; the client company for its own candidates and employees; and service providers that run the system for us (hosting, email and WhatsApp delivery). Identity numbers are stored encrypted. A client that keeps its data on its own storage is never sent to an outside AI service.</p>
      <h2 className="h-section">How long we keep it</h2>
      <p>Rejected candidates&rsquo; profiles are removed after the period the consultancy sets (by default [24] months). Former employees&rsquo; personal details are removed after [8] years, the period for which payroll and statutory records are commonly kept; dates and pay history that filings depend on may remain without your name. Delivered messages are removed after about a year.</p>
      <h2 className="h-section">Your rights</h2>
      <p>You may ask to see what we hold about you, to correct it, to have it erased, to withdraw consent, and to complain. We act on a written request within [30] days: we can give you a copy of your data and, unless a law requires us to keep part of it, erase it, keeping only a log entry that does not identify you. Ask the consultancy that contacted you, or write to [privacy contact email].</p>
      <h2 className="h-section">Messages</h2>
      <p>Reminder emails carry an unsubscribe link, and replying STOP to a WhatsApp message stops WhatsApp messages to that number.</p>
      <h2 className="h-section">Contact</h2>
      <p>[Company name], [address]. Grievance officer: [name], [email].</p>
    </LegalPage>
  );
}
