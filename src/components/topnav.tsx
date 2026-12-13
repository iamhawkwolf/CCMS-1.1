"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState, type ReactNode } from "react";

export interface NavItem { href: string; label: string }

const LEAF = "M24 23.500C15.500 20 15.500 9.500 24 4.500c8.500 5 8.500 15.500 0 19z";
const LEAVES: [number, number, number][] = [[-66, 0.8, 0.7], [66, 0.8, 0.7], [-33, 0.92, 0.86], [33, 0.92, 0.86], [0, 1, 1]];
const ROOTS: [string, number, number][] = [["M24 25C24 31 19.500 33.500 19.500 41", 1.9, 0.95], ["M24 25C21.500 29.500 14.500 30.500 12.500 38.500", 1.5, 0.8]];

/** The Banyanroot mark: a leafy crown over a mirrored root system, on a deep-blue tile. */
export function Logo({ size = 34, animate = false }: { size?: number; animate?: boolean }) {
  return (
    <svg width={size} height={size} viewBox="0 0 48 48" aria-hidden className={animate ? "br-anim" : undefined}>
      <defs>
        <linearGradient id="br-tile" x1="6" y1="0" x2="42" y2="48" gradientUnits="userSpaceOnUse"><stop offset="0" stopColor="#1b3550" /><stop offset="1" stopColor="#07111b" /></linearGradient>
        <radialGradient id="br-glow" cx="24" cy="14" r="24" gradientUnits="userSpaceOnUse"><stop offset="0" stopColor="#458eec" stopOpacity=".42" /><stop offset="1" stopColor="#458eec" stopOpacity="0" /></radialGradient>
        <linearGradient id="br-leaf" x1="24" y1="4" x2="24" y2="24" gradientUnits="userSpaceOnUse"><stop offset="0" stopColor="#fff" /><stop offset="1" stopColor="#a9c8f6" /></linearGradient>
      </defs>
      <rect width="48" height="48" rx="11" fill="url(#br-tile)" />
      <rect width="48" height="48" rx="11" fill="url(#br-glow)" />
      <rect x=".5" y=".5" width="47" height="47" rx="10.5" fill="none" stroke="#fff" strokeOpacity=".14" />
      {LEAVES.map(([a, sc, o], i) => (
        <g key={a} className="br-lf" style={{ "--i": i } as React.CSSProperties}>
          <path d={LEAF} fill="url(#br-leaf)" opacity={o} transform={`translate(24 24) rotate(${a}) scale(${sc}) translate(-24 -24)`} />
        </g>
      ))}
      <g fill="none" stroke="#6fa6f2" strokeLinecap="round">
        <path d="M24 25V42" strokeWidth="2.4" className="br-rt" pathLength={1} style={{ "--i": 0 } as React.CSSProperties} />
        {ROOTS.map(([d, w, o]) => (
          <g key={d}>
            <path d={d} strokeWidth={w} opacity={o} className="br-rt" pathLength={1} style={{ "--i": 1 } as React.CSSProperties} />
            <path d={d} strokeWidth={w} opacity={o} className="br-rt" pathLength={1} style={{ "--i": 1 } as React.CSSProperties} transform="translate(48 0) scale(-1 1)" />
          </g>
        ))}
      </g>
      <circle cx="24" cy="24" r="2.200" fill="#fff" />
    </svg>
  );
}

/** "Banyan" in the ink colour, "root" in brand blue. */
export function Wordmark({ className = "" }: { className?: string }) {
  return <span className={`font-semibold tracking-tight ${className}`}>Banyan<span style={{ color: "var(--blue-ink)" }}>root</span></span>;
}

const stroke = { fill: "none", stroke: "currentColor", strokeWidth: 1.7, strokeLinecap: "round", strokeLinejoin: "round" } as const;

// The menu is long, so everyday places stay as tabs and the rest sit under four headings. A page not named here goes under "More".
const PRIMARY = ["/app", "/app/clients", "/app/tasks", "/app/candidates", "/app/requisitions"];
const GROUPS: Array<{ label: string; hrefs: string[] }> = [
  { label: "Hiring", hrefs: ["/app/waiting", "/app/interviews", "/app/offers", "/app/placements", "/app/performance"] },
  { label: "Billing", hrefs: ["/app/time", "/app/invoices"] },
  { label: "HR and compliance", hrefs: ["/app/compliance", "/app/employees", "/app/vault", "/app/documents", "/app/portal"] },
];

export function groupNav(items: NavItem[]): { primary: NavItem[]; groups: Array<{ label: string; items: NavItem[] }> } {
  const primary = items.filter((i) => PRIMARY.includes(i.href));
  const used = new Set(primary.map((i) => i.href));
  const groups = GROUPS.map((g) => ({ label: g.label, items: items.filter((i) => g.hrefs.includes(i.href)) }));
  groups.forEach((g) => g.items.forEach((i) => used.add(i.href)));
  groups.push({ label: "More", items: items.filter((i) => !used.has(i.href)) });
  return { primary, groups: groups.filter((g) => g.items.length > 0) };
}

function NavGroup({ label, items, active }: { label: string; items: NavItem[]; active: (href: string) => boolean }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const path = usePathname();
  useEffect(() => setOpen(false), [path]);
  useEffect(() => {
    if (!open) return;
    const away = (e: MouseEvent) => { if (!ref.current?.contains(e.target as Node)) setOpen(false); };
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    document.addEventListener("mousedown", away);
    document.addEventListener("keydown", esc);
    return () => { document.removeEventListener("mousedown", away); document.removeEventListener("keydown", esc); };
  }, [open]);
  const here = items.some((i) => active(i.href));
  return (
    <div ref={ref} className={`tab-group${open ? " open" : ""}`}>
      <button type="button" className="tab tab-group-btn" aria-expanded={open} aria-haspopup="true" aria-current={here ? "page" : undefined} onClick={() => setOpen((o) => !o)}>{label} <span aria-hidden>▾</span></button>
      <div className="tab-group-panel">
        {items.map((i) => <Link key={i.href} href={i.href} className="tab" aria-current={active(i.href) ? "page" : undefined}>{i.label}</Link>)}
      </div>
    </div>
  );
}

export function TopNav({ items, brand, initials, who, unread, showSettings, signOut, search }: { items: NavItem[]; brand: string; initials: string; who: string; unread: number; showSettings: boolean; signOut: () => Promise<void>; search?: ReactNode }) {
  const path = usePathname();
  const active = (href: string) => (href === "/app" ? path === "/app" : path.startsWith(href));
  const { primary, groups } = groupNav(items);
  const [menu, setMenu] = useState(false);
  useEffect(() => setMenu(false), [path]);
  return (
    <header className="topbar">
      <Link href="/app" className="flex items-center gap-3" aria-label="Banyanroot home">
        <Logo />
        <span className="leading-tight">
          <Wordmark className="block text-[.95rem]" />
          <span className="faint block max-w-40 truncate text-[.7rem]">{brand}</span>
        </span>
      </Link>

      <button type="button" className="tab nav-menu-btn" aria-expanded={menu} aria-controls="main-nav" onClick={() => setMenu((m) => !m)}>{menu ? "Close menu" : "Menu"}</button>
      <nav id="main-nav" className={`tabs${menu ? " menu-open" : ""}`} aria-label="Main">
        {primary.map((i) => (
          <Link key={i.href} href={i.href} className="tab" aria-current={active(i.href) ? "page" : undefined}>{i.label}</Link>
        ))}
        {groups.map((g) => <NavGroup key={g.label} label={g.label} items={g.items} active={active} />)}
      </nav>

      <div className="topbar-actions flex items-center gap-2">
        {search}
        <Link href="/app/inbox" className="icon-btn" aria-label={unread ? `Inbox, ${unread} unread` : "Inbox"} aria-current={path.startsWith("/app/inbox") ? "page" : undefined}>
          <svg viewBox="0 0 24 24" {...stroke} aria-hidden><path d="M6 8a6 6 0 0 1 12 0c0 7 3 8 3 8H3s3-1 3-8M10.3 21a1.94 1.94 0 0 0 3.4 0" /></svg>
          {unread > 0 && <span className="dot-count" aria-hidden>{unread > 9 ? "9+" : unread}</span>}
        </Link>
        {showSettings && (
          <Link href="/app/settings" className="icon-btn" aria-label="Settings" aria-current={path.startsWith("/app/settings") ? "page" : undefined}>
            <svg viewBox="0 0 24 24" {...stroke} aria-hidden><path d="M20 7h-9M14 17H5" /><circle cx="17" cy="17" r="3" /><circle cx="7" cy="7" r="3" /></svg>
          </Link>
        )}
        <Link href="/app/profile" className="avatar" title={`${who}. My profile`} aria-label={`My profile (${who})`} aria-current={path.startsWith("/app/profile") ? "page" : undefined}>{initials}</Link>
        <form action={signOut}><button className="btn btn-sm" type="submit">Sign out</button></form>
      </div>
    </header>
  );
}
