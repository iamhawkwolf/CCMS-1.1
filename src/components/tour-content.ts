/**
 * The guided tour shown in the demo account: main areas first, then the things inside each one.
 * Steps only describe what the app really does today. Add a step here and it appears in the tour.
 */
export interface TourStep {
  title: string;
  body: string;
  /** Short list of the things on this screen worth pointing at. */
  points?: string[];
  /** Page to open for this step. */
  route?: string;
  /** Open the first item of a list on `route` (a path prefix such as "/app/clients/"). */
  follow?: string;
  /** CSS selector to highlight, for example a menu tab. */
  target?: string;
  /** Text of a heading on the page to scroll to and highlight. */
  focus?: string;
}

export interface TourTopic {
  id: string;
  title: string;
  summary: string;
  adminOnly?: boolean;
  steps: TourStep[];
}

const tab = (href: string) => `.tabs a[href="${href}"]`;

export const TOUR: TourTopic[] = [
  {
    id: "dashboard",
    title: "Dashboard",
    summary: "Your day at a glance",
    steps: [
      { title: "Start here every morning", body: "The dashboard pulls the whole consultancy onto one page, so nothing waits in someone's head.", route: "/app", target: tab("/app") },
      { title: "What is late", body: "Requisitions past their deadline are listed first, because those are the ones a client will ask about.", route: "/app", focus: "Requisitions past their deadline" },
      { title: "Your clients", body: "One card per client with what is due for them. Click a card to open that client.", route: "/app", focus: "Clients" },
      { title: "The next two weeks", body: "Compliance filings and tasks due in the next 14 days, across every client.", route: "/app", focus: "Next 14 days" },
      { title: "Workload and candidate activity", body: "How busy the filing desk is, and how many candidates moved on the hiring side.", route: "/app", focus: "Candidate activity" },
    ],
  },
  {
    id: "clients",
    title: "1. Onboard a client",
    summary: "Add a company, set the fee terms, give them a login",
    steps: [
      { title: "All your clients", body: "Every company you work for, in one list. Each client only ever sees their own data.", route: "/app/clients", target: tab("/app/clients") },
      { title: "Add a new client", body: "This is the form you fill in on the first call with a new client.", points: ["Company name and the state they are in. The state decides which compliance deadlines apply.", "Which services you provide, so only the right modules switch on.", "Contact details for the person you deal with."], route: "/app/clients/new" },
      { title: "A client's page", body: "Opening a client shows everything about that one company.", route: "/app/clients", follow: "/app/clients/" },
      { title: "Placement fee terms", body: "The fee you agreed with this client is stored here, so invoices use the same terms every time.", focus: "Placement fee" },
      { title: "Compliance calendar", body: "PF, ESI, TDS and similar deadlines are generated for the client automatically, with the due date and who owns it.", focus: "Upcoming compliance and tasks" },
      { title: "Requisitions for this client", body: "Every opening the client has asked you to fill, with a link to the full list.", focus: "Requisitions" },
      { title: "Who works on this client", body: "Assign executives here. A consultant only sees the clients they are assigned to.", focus: "Team on this client" },
      { title: "Give the client a login", body: "Send an invite so the client can log in to their own portal, see masked candidates and shortlist or reject them.", focus: "Client portal access" },
    ],
  },
  {
    id: "requisitions",
    title: "2. Get the requirement",
    summary: "Department, JD, budget and who is working on it",
    steps: [
      { title: "All requisitions", body: "Every opening across all clients. Filter by status or how long it has been open, and save the filters you use often as a view.", points: ["Age badge shows days open. It turns red after 60 days.", "Saved views for the lists you open every day."], route: "/app/requisitions", target: tab("/app/requisitions") },
      { title: "Log a new requisition", body: "Fill this in while the client is still on the phone.", points: ["Role and department being hired for.", "Number of openings and where the request came from.", "Location, experience range and must-have skills.", "Budget range, notice period and the deadline.", "Priority and call notes, and which executive owns it."], route: "/app/requisitions/new" },
      { title: "One requisition in full", body: "The requirement panel keeps every detail in one place, so nobody has to scroll back through messages.", route: "/app/requisitions", follow: "/app/requisitions/" },
      { title: "The requirement", body: "Department, location, experience, budget, notice period, skills and the notes from the call.", focus: "Requirement" },
      { title: "Share the job description safely", body: "Create a share link for the JD. Email and phone numbers are masked and the page carries a watermark, so it cannot be passed around as the client's own.", points: ["Masked contact details.", "Watermarked page.", "A link you can switch off."] },
      { title: "Hold, cancel or reopen", body: "Every status change asks for a reason, and the reason is kept in the history.", points: ["Put on hold when the client freezes hiring.", "Cancel with a reason.", "Reopen if a joiner drops out."] },
    ],
  },
  {
    id: "resumes",
    title: "3. Resumes and match %",
    summary: "Upload a resume, see how well it fits",
    steps: [
      { title: "Upload a resume on the requisition", body: "The executive uploads the candidate's resume on the requisition itself. The app reads it and fills in the details, so nothing is typed twice.", route: "/app/requisitions", follow: "/app/requisitions/" },
      { title: "What the reader picks up", body: "Name, contact, current role and employer, years of experience, location, skills and the full work history. It works without AI, and an AI reader can be switched on in Settings. The page opens the review for you as soon as the file is read.", points: ["Current company and role.", "Every job with its from and to dates.", "Skills, certifications, languages and a short summary.", "Everything is editable before you submit, and is kept on the candidate."] },
      { title: "Match % before you submit", body: "Before the profile goes to the client, the review screen shows how well it fits this requisition, with reasons and gaps.", points: ["Skills carry the most weight, then location, experience, notice period and budget.", "Green is 70% or more, blue is 40% or more, red is below.", "Only the things the requisition states are counted."] },
      { title: "Submitted profiles", body: "Each submitted profile keeps its match % on the requisition, along with where it is in the process.", focus: "Profiles" },
      { title: "The candidate pool", body: "Every candidate you have ever submitted stays in the pool. Search by skill, location or experience, and save searches you repeat.", route: "/app/candidates", target: tab("/app/candidates") },
      { title: "Upload resumes straight into the pool", body: "No requisition yet? Upload resumes from the Candidates tab. Each one is read, you check the details, and the person joins the pool with the original file attached.", points: ["PDF or Word, several at once.", "Same phone or email already in the pool: that record is updated, no second one.", "Nothing is sent to any client."], route: "/app/candidates/resumes" },
      { title: "Suggested from the pool", body: "On a requisition the app also suggests people already in your pool who fit, so you do not start from zero.", points: ["Duplicate finder to merge the same person entered twice.", "Import a sheet of candidates in one go, or add one by hand."] },
    ],
  },
  {
    id: "pipeline",
    title: "4. After the submission",
    summary: "Client feedback, interviews, offers, joining",
    steps: [
      { title: "Waiting on client", body: "Profiles the client has not replied to yet, oldest first. This is the list to chase.", route: "/app/waiting", target: tab("/app/waiting") },
      { title: "Interviews", body: "Every scheduled interview in one place, with date, time and the candidate.", route: "/app/interviews", target: tab("/app/interviews") },
      { title: "Offers", body: "Offers made, accepted or declined, and when the candidate is due to join. If someone drops out, the requisition can be reopened.", route: "/app/offers", target: tab("/app/offers") },
      { title: "Placements and invoices", body: "A joiner becomes a placement, and the fee is worked out from the terms agreed with that client.", route: "/app/placements", target: tab("/app/placements") },
      { title: "Invoices", body: "Raise and track the invoice for each placement.", route: "/app/invoices", target: tab("/app/invoices") },
    ],
  },
  {
    id: "performance",
    title: "5. Executive performance",
    summary: "How each recruiter is doing",
    steps: [
      { title: "Performance page", body: "One row per recruiter, for the last 30, 90, 180 or 365 days. Admins see everyone, and a consultant sees only their own row.", route: "/app/performance", target: tab("/app/performance") },
      { title: "Workload", body: "Open requisitions and how many are overdue, so you see who is overloaded.", points: ["Open and overdue requisitions.", "Filled requisitions in the period."] },
      { title: "Output", body: "How many profiles were submitted, shortlisted, interviewed, offered and joined.", points: ["Shortlist rate: shortlisted out of submitted.", "Average match %: how well the profiles they send fit."] },
      { title: "Speed", body: "Average days from a requisition being logged to the first profile submitted.", points: ["The Everyone row gives the consultancy total to compare against."] },
    ],
  },
  {
    id: "tasks",
    title: "6. Tasks and compliance",
    summary: "Filing deadlines and who owns them",
    steps: [
      { title: "Tasks", body: "Every compliance deadline and to-do across all clients, with owner and due date.", route: "/app/tasks", target: tab("/app/tasks") },
      { title: "Documents", body: "Letters and documents made from templates, kept with the client they belong to.", route: "/app/documents", target: tab("/app/documents") },
    ],
  },
  {
    id: "people",
    title: "7. People and HR",
    summary: "Employees, leave, onboarding, policies",
    steps: [
      { title: "People", body: "Employee records for the clients whose HR you run, with leave, onboarding, exits and policies.", route: "/app/employees", target: ".tabs a[href='/app/employees'], .tabs a[href='/app/vault']" },
      { title: "Leave and attendance", body: "Leave balances, policies and a team calendar.", route: "/app/leave" },
      { title: "Onboarding and exits", body: "Checklists for new joiners and a guided exit with the full and final settlement.", route: "/app/onboarding" },
      { title: "Policies", body: "Policy documents, handbooks and the POSH register, with a record of who has read what.", route: "/app/policies" },
    ],
  },
  {
    id: "team",
    title: "8. Team and settings",
    summary: "Add executives, switch modules on and off",
    adminOnly: true,
    steps: [
      { title: "Team", body: "Add executives and set whether each is an admin or a consultant. A consultant only sees the clients they are assigned to.", route: "/app/team", target: tab("/app/team") },
      { title: "Settings", body: "Switch modules on or off for the whole account or for one client, and choose how resumes are read.", route: "/app/settings", target: "a[aria-label='Settings']" },
    ],
  },
];
