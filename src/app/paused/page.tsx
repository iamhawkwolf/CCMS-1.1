import type { Metadata } from "next";
import { PausedCard } from "@/components/paused-card";

export const metadata: Metadata = { title: "Account paused", robots: { index: false, follow: false } };

export default function PausedPage() {
  return <PausedCard own />;
}
