import type { Metadata } from "next";
import { LegalPage } from "@/components/legal-page";

export const metadata: Metadata = { title: "Terms of use" };

// A starting text. Have it reviewed and completed (square brackets) before going live. See docs/privacy-and-security.md.
export default function Terms() {
  return (
    <LegalPage title="Terms of use" updated="December 2026">
      <p>These terms cover your use of Banyanroot, the service HR consultancies use to run work for their client companies. By signing in, or by using a link we send you, you agree to them.</p>
      <h2 className="h-section">Accounts</h2>
      <p>Keep your password and links private; do not share a link meant for you. You are responsible for what is done with your account. Tell the consultancy at once if you think someone else has used it.</p>
      <h2 className="h-section">What you may upload</h2>
      <p>Upload only documents you are entitled to share, in the formats and sizes allowed, and nothing unlawful or harmful. We may remove files that break this.</p>
      <h2 className="h-section">The service</h2>
      <p>We work to keep the service available and your data safe, but we cannot promise it will never be interrupted. Figures and dates it produces (for example compliance due dates and GST) are aids; the consultancy and you remain responsible for checking them against the law.</p>
      <h2 className="h-section">Data</h2>
      <p>How personal data is handled is described in the <a className="underline" href="/privacy">privacy policy</a>.</p>
      <h2 className="h-section">Changes and law</h2>
      <p>We may update these terms and will show the date above. These terms are governed by the laws of India, with the courts of [city] having jurisdiction.</p>
      <h2 className="h-section">Contact</h2>
      <p>[Company name], [address], [email].</p>
    </LegalPage>
  );
}
