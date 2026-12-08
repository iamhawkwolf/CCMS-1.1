"use client";
import { useEffect, useState } from "react";

const two = (n: number) => String(n).padStart(2, "0");

/** The running time of a timer, ticking each second from the moment it started (server time, so another tab shows the same). */
export function TimerClock({ since }: { since: string }) {
  const start = new Date(since).getTime();
  const [now, setNow] = useState<number | null>(null);
  useEffect(() => { setNow(Date.now()); const t = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(t); }, []);
  const s = now === null ? 0 : Math.max(0, Math.floor((now - start) / 1000));
  return <span className="tabular-nums" suppressHydrationWarning>{two(Math.floor(s / 3600))}:{two(Math.floor((s % 3600) / 60))}:{two(s % 60)}</span>;
}
