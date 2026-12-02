"use client";
import { useFormStatus } from "react-dom";
import { LoadingMark } from "@/components/loading-mark";

/** Rebuilding the demo takes a while on a hosted copy: show the animated mark over the page until it lands. */
export function ResetDemoButton() {
  const { pending } = useFormStatus();
  return (
    <>
      <button className="btn btn-sm" type="submit" disabled={pending}>{pending ? "Resetting..." : "Reset demo data"}</button>
      {pending && <div className="loading-full"><LoadingMark label="Rebuilding the demo data" hint="This can take up to a minute. Please keep this page open." size={84} /></div>}
    </>
  );
}
