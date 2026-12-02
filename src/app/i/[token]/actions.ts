"use server";
import { redirect } from "next/navigation";
import { bookSlot } from "@/lib/services/interview";

/** The candidate picks one of the offered times. The signed link is the only credential. */
export async function bookInterview(token: string, form: FormData): Promise<void> {
  const res = await bookSlot(token, String(form.get("slot") ?? ""));
  redirect(`/i/${encodeURIComponent(token)}${res.ok ? "?booked=1" : `?error=${encodeURIComponent(res.error)}`}`);
}
