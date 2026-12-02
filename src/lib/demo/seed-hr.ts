// Sample HR data for the demo consultancy: employees with job history, so the People screens have something to show.
// Called from resetDemo(). It only ever writes rows that belong to the demo consultancy's clients.
import type { Client, PrismaClient } from "@prisma/client";
import { encryptSecret, hasEncryptionKey } from "@/lib/crypto/secret";
import { addDaysUtc, addMonthsUtc, utcDate } from "@/lib/hr/dates";
import { istToday } from "@/lib/time";

export interface HrSeedInput {
  consultancyId: string;
  adminId: string;
  clients: { acme: Client; zenith: Client; bluewave: Client; greenfield: Client };
  staff: { meera: string; karan: string };
  now: Date;
}

interface Row { key: string; client: "acme" | "zenith" | "bluewave" | "greenfield"; name: string; code: string; title: string; dept: string; loc: string; joinedDays: number; ctc: number; reportsTo?: string; email: string; phone: string; status?: "ONBOARDING" | "ACTIVE" | "ON_NOTICE" | "EXITED"; birthdayInDays?: number; anniversaryInDays?: number; probationInDays?: number; age?: number }

const ROWS: Row[] = [
  { key: "suresh", client: "acme", name: "Suresh Kamath", code: "E001", title: "Plant Manager", dept: "Operations", loc: "Bengaluru", joinedDays: -2100, ctc: 1800000, email: "suresh.k@acme.example", phone: "9845100001", birthdayInDays: 3, age: 47 },
  { key: "lakshmi", client: "acme", name: "Lakshmi Bhat", code: "E002", title: "Finance Controller", dept: "Finance", loc: "Bengaluru", joinedDays: -1500, ctc: 1500000, reportsTo: "suresh", email: "lakshmi.b@acme.example", phone: "9845100002", age: 41 },
  { key: "mohan", client: "acme", name: "Mohan Das", code: "E003", title: "Payroll Executive", dept: "Finance", loc: "Bengaluru", joinedDays: -700, ctc: 420000, reportsTo: "lakshmi", email: "mohan.d@acme.example", phone: "9845100003", age: 33 },
  { key: "deepa", client: "acme", name: "Deepa Hegde", code: "E004", title: "HR Executive", dept: "HR", loc: "Bengaluru", joinedDays: -730, ctc: 380000, reportsTo: "suresh", email: "deepa.h@acme.example", phone: "9845100004", anniversaryInDays: 2, age: 30 },
  { key: "imran", client: "acme", name: "Imran Qureshi", code: "E005", title: "Machine Operator", dept: "Production", loc: "Peenya", joinedDays: -175, ctc: 300000, reportsTo: "suresh", email: "imran.q@acme.example", phone: "9845100005", probationInDays: 5, age: 27 },
  { key: "kavya", client: "acme", name: "Kavya Rao", code: "E006", title: "Accounts Assistant", dept: "Finance", loc: "Bengaluru", joinedDays: 3, ctc: 360000, reportsTo: "lakshmi", email: "kavya.r@mail.example", phone: "9845100006", status: "ONBOARDING", age: 24 },
  { key: "vinod", client: "acme", name: "Vinod Kulkarni", code: "E000", title: "Stores Supervisor", dept: "Operations", loc: "Peenya", joinedDays: -2600, ctc: 540000, reportsTo: "suresh", email: "vinod.k@mail.example", phone: "9845100007", status: "ACTIVE", age: 44 },
  { key: "arvind", client: "zenith", name: "Arvind Mehta", code: "Z-01", title: "Branch Manager", dept: "Operations", loc: "Mumbai", joinedDays: -1900, ctc: 1900000, email: "arvind.m@zenith.example", phone: "9845200001", age: 45 },
  { key: "sunita", client: "zenith", name: "Sunita Pawar", code: "Z-02", title: "Dispatch Lead", dept: "Operations", loc: "Mumbai", joinedDays: -900, ctc: 520000, reportsTo: "arvind", email: "sunita.p@zenith.example", phone: "9845200002", age: 34 },
  { key: "rahul", client: "zenith", name: "Rahul Desai", code: "Z-03", title: "Fleet Coordinator", dept: "Operations", loc: "Pune", joinedDays: -420, ctc: 480000, reportsTo: "arvind", email: "rahul.d@zenith.example", phone: "9845200003", age: 31 },
  { key: "pooja", client: "zenith", name: "Pooja Shetty", code: "Z-04", title: "Accounts Executive", dept: "Finance", loc: "Mumbai", joinedDays: -1100, ctc: 450000, reportsTo: "arvind", email: "pooja.s@zenith.example", phone: "9845200004", age: 32 },
  { key: "karthikeyan", client: "bluewave", name: "Karthikeyan R", code: "B101", title: "Plant Head", dept: "Production", loc: "Chennai", joinedDays: -3000, ctc: 2200000, email: "karthikeyan.r@bluewave.example", phone: "9845300001", age: 50 },
  { key: "selvi", client: "bluewave", name: "Selvi Murugan", code: "B102", title: "Quality Manager", dept: "Quality", loc: "Chennai", joinedDays: -1600, ctc: 1100000, reportsTo: "karthikeyan", email: "selvi.m@bluewave.example", phone: "9845300002", age: 39 },
  { key: "ramesh", client: "bluewave", name: "Ramesh Babu", code: "B103", title: "Production Chemist", dept: "Production", loc: "Chennai", joinedDays: -500, ctc: 480000, reportsTo: "karthikeyan", email: "ramesh.b@bluewave.example", phone: "9845300003", age: 29 },
  { key: "farah", client: "greenfield", name: "Farah Sheikh", code: "G-1", title: "Operations Head", dept: "Operations", loc: "Bengaluru", joinedDays: -1300, ctc: 1400000, email: "farah.s@greenfield.example", phone: "9845400001", age: 40 },
  { key: "naveen", client: "greenfield", name: "Naveen Gowda", code: "G-2", title: "Packaging Supervisor", dept: "Production", loc: "Bengaluru", joinedDays: -300, ctc: 360000, reportsTo: "farah", email: "naveen.g@greenfield.example", phone: "9845400002", age: 28 },
];

export interface HrSeedResult { employees: Record<string, string>; counts: { employees: number } }

export async function seedHr(db: PrismaClient, input: HrSeedInput): Promise<HrSeedResult> {
  const today = istToday(input.now);
  const ids: Record<string, string> = {};
  const encrypt = hasEncryptionKey();
  for (const r of ROWS) {
    const client = input.clients[r.client];
    let joinedOn = addDaysUtc(today, r.joinedDays);
    if (r.anniversaryInDays !== undefined) joinedOn = utcDate(today.getUTCFullYear() - 2, addDaysUtc(today, r.anniversaryInDays).getUTCMonth() + 1, addDaysUtc(today, r.anniversaryInDays).getUTCDate());
    const probationEndsOn = r.probationInDays !== undefined ? addDaysUtc(today, r.probationInDays) : addMonthsUtc(joinedOn, 6);
    if (r.probationInDays !== undefined) joinedOn = addMonthsUtc(probationEndsOn, -6);
    const dob = (() => {
      const base = addDaysUtc(today, r.birthdayInDays ?? 100 + r.name.length * 7);
      return utcDate(today.getUTCFullYear() - (r.age ?? 35), base.getUTCMonth() + 1, base.getUTCDate());
    })();
    const e = await db.employee.create({
      data: {
        clientId: client.id, empCode: r.code, name: r.name, email: r.email, phone: r.phone, designation: r.title, department: r.dept, location: r.loc, joinedOn, dateOfBirth: dob,
        gender: ["Lakshmi", "Deepa", "Kavya", "Sunita", "Pooja", "Selvi", "Farah"].includes(r.name.split(" ")[0]!) ? "Female" : "Male",
        noticeDays: r.ctc >= 1000000 ? 90 : 30, probationEndsOn, annualCtc: r.ctc, status: r.status ?? "ACTIVE", managerId: r.reportsTo ? ids[r.reportsTo] : null,
        ...(encrypt && ["suresh", "lakshmi", "mohan"].includes(r.key) ? { panEnc: encryptSecret(`ABCPD${1000 + r.name.length * 37}K`), aadhaarEnc: encryptSecret("5555" + String(1000 + r.name.length)), bankAccountEnc: encryptSecret("5010099" + String(100000 + r.name.length * 11)), bankIfsc: "HDFC0000123", bankName: "HDFC Bank", uan: "100" + String(900000000 + r.name.length * 13).slice(0, 9) } : {}),
        jobHistory: { create: [{ effectiveFrom: joinedOn, designation: r.title, department: r.dept, annualCtc: Math.round(r.ctc / (r.joinedDays < -900 ? 1.18 : 1) / 1000) * 1000, note: "Joined", createdById: input.adminId }, ...(r.joinedDays < -900 ? [{ effectiveFrom: addMonthsUtc(today, -9), annualCtc: r.ctc, note: "Annual increment", createdById: input.adminId }] : [])] },
      },
    });
    ids[r.key] = e.id;
  }
  await db.employeeNote.createMany({ data: [{ employeeId: ids.suresh!, body: "Prefers email over WhatsApp for anything about salary.", createdById: input.adminId }, { employeeId: ids.imran!, body: "Supervisor says the probation review can be done on the shop floor.", createdById: input.staff.meera }] });
  return { employees: ids, counts: { employees: ROWS.length } };
}
