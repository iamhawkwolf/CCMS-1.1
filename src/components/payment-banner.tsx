import { fmtDate } from "@/components/ui";

/** Shown to a consultancy's own admins when its Banyanroot payment is late. It never blocks anything: pausing is the owner's separate decision. */
export function PaymentBanner({ state, daysLate, until }: { state: "DUE" | "OVERDUE"; daysLate: number; until: Date | null }) {
  const overdue = state === "OVERDUE";
  return (
    <div className="glass-flat mb-4 flex flex-wrap items-center gap-3 px-4 py-3 text-sm" role={overdue ? "alert" : "status"}>
      <span className={`badge ${overdue ? "b-red" : "b-blue"}`}>{overdue ? "Payment overdue" : "Payment due"}</span>
      <span className="dim">
        {until ? `Your Banyanroot plan was paid until ${fmtDate(until)}${daysLate > 0 ? ` (${daysLate} day${daysLate === 1 ? "" : "s"} ago)` : ""}. ` : "Your Banyanroot payment did not go through. "}
        Please pay or contact Banyanroot so your account stays on.
      </span>
    </div>
  );
}
