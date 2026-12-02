// Writes three sample resumes (with phone, email, address and LinkedIn in them) to docs/demo-resumes, for showing resume
// masking in a demo: upload one on a requisition, and the client sees none of those details.  Run: node scripts/make-demo-resumes.mjs
import { PDFDocument, StandardFonts, rgb } from "pdf-lib";
import { mkdir, writeFile } from "node:fs/promises";

const people = [
  { file: "Anita-Sharma-Resume.pdf", name: "Anita Sharma", phone: "+91 98450 12345", email: "anita.sharma84@gmail.com", addr: "Flat 12B, Lakeview Apartments, HSR Layout, Bengaluru 560102", li: "linkedin.com/in/anita-sharma-hr",
    summary: "Payroll and compliance professional with 7 years of experience running monthly payroll for 800+ employees across 3 states.",
    jobs: [["Senior Payroll Executive, Prime Payroll Services", "2021 - Present", "Run end-to-end payroll, PF, ESI and professional tax returns; reduced payroll errors by 40%."], ["Payroll Associate, Orbit Staffing", "2017 - 2021", "Processed salaries and reimbursements for 350 employees; handled statutory audits."]],
    skills: "Payroll, PF and ESI returns, TDS, Tally, Keka, MS Excel, Labour law compliance", edu: "B.Com, Bangalore University (2016); Diploma in Payroll Management, NIPM (2018)" },
  { file: "Rahul-Verma-Resume.pdf", name: "Rahul Verma", phone: "+91 99001 77889", email: "rahul.verma.ops@outlook.com", addr: "House No. 45, 3rd Cross, Indiranagar, Bengaluru 560038", li: "linkedin.com/in/rahulverma-ops",
    summary: "Plant operations manager with 12 years in textile manufacturing, leading a 150-member shop floor and lean programmes.",
    jobs: [["Plant Manager, Kaveri Textiles", "2019 - Present", "Own production, quality and safety for a 3-shift plant; improved OEE from 62% to 78%."], ["Production Manager, Sapphire Mills", "2013 - 2019", "Led lean and 5S rollout; cut rework by 25%."]],
    skills: "Lean manufacturing, Six Sigma, OEE, Safety and statutory compliance, SAP PP, Team leadership", edu: "B.E. Mechanical, RVCE Bengaluru (2011); Six Sigma Green Belt (2015)" },
  { file: "Meera-Nair-Resume.pdf", name: "Meera Nair", phone: "+91 97410 55021", email: "meera.nair.talent@gmail.com", addr: "Plot 7, Green Park Colony, Whitefield, Bengaluru 560066", li: "linkedin.com/in/meeranair-talent",
    summary: "Talent acquisition lead with 9 years of IT and non-IT hiring, from sourcing to offer management.",
    jobs: [["Talent Acquisition Lead, Nimbus Tech", "2020 - Present", "Hired 220+ engineers and managers a year with a team of 4; cut time to fill from 45 to 28 days."], ["Recruiter, Hiremax Consulting", "2015 - 2020", "Handled 12 client accounts in staffing; consistently above placement target."]],
    skills: "Sourcing, Boolean search, Stakeholder management, ATS, Offer negotiation, Employer branding", edu: "MBA (HR), Christ University (2015)" },
];

await mkdir("docs/demo-resumes", { recursive: true });
for (const p of people) {
  const pdf = await PDFDocument.create();
  const reg = await pdf.embedFont(StandardFonts.Helvetica), bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  const page = pdf.addPage([595, 842]);
  let y = 790;
  const line = (t, o = {}) => { page.drawText(t, { x: 50, y, size: o.size ?? 10.5, font: o.bold ? bold : reg, color: rgb(0.1, 0.1, 0.1) }); y -= o.gap ?? 16; };
  const wrap = (t, o = {}) => { const words = t.split(" "); let cur = ""; for (const w of words) { if ((cur + " " + w).length > 95) { line(cur.trim(), o); cur = w; } else cur += " " + w; } if (cur.trim()) line(cur.trim(), o); };
  line(p.name, { size: 22, bold: true, gap: 26 });
  line(`Phone: ${p.phone}   |   Email: ${p.email}`);
  line(`Address: ${p.addr}`);
  line(`LinkedIn: ${p.li}`, { gap: 28 });
  line("SUMMARY", { bold: true }); wrap(p.summary, { gap: 14 }); y -= 12;
  line("EXPERIENCE", { bold: true });
  for (const [t, d, b] of p.jobs) { line(`${t}  (${d})`, { bold: true, gap: 14 }); wrap(b, { gap: 14 }); y -= 8; }
  line("SKILLS", { bold: true }); wrap(p.skills, { gap: 14 }); y -= 12;
  line("EDUCATION", { bold: true }); wrap(p.edu, { gap: 14 });
  await writeFile(`docs/demo-resumes/${p.file}`, await pdf.save());
}
console.log("wrote", people.length, "resumes");
