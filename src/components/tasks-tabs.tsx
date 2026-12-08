import Link from "next/link";

export type TasksTab = "list" | "board" | "workload" | "templates";

const TABS: Array<{ id: TasksTab; href: string; label: string }> = [
  { id: "list", href: "/app/tasks", label: "List" },
  { id: "board", href: "/app/tasks?view=board", label: "Board" },
  { id: "workload", href: "/app/tasks/workload", label: "Workload" },
  { id: "templates", href: "/app/tasks/templates", label: "Templates" },
];

/** The sub-menu on the Tasks screens. */
export function TasksTabs({ active }: { active: TasksTab }) {
  return (
    <nav className="tabs mb-5" aria-label="Tasks">
      {TABS.map((t) => <Link key={t.id} href={t.href} className="tab" aria-current={t.id === active ? "page" : undefined}>{t.label}</Link>)}
    </nav>
  );
}
