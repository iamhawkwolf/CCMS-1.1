"use server";
import { redirect } from "next/navigation";
import { candidateAnswer } from "@/lib/services/offer";

/** The candidate's answer. The signed link is the only credential; the offer's own rules decide whether it is still open. */
export async function answerOffer(token: string, form: FormData): Promise<void> {
  const action = String(form.get("action") ?? "");
  if (action !== "accept" && action !== "decline" && action !== "counter") redirect(`/o/${encodeURIComponent(token)}?error=${encodeURIComponent("Choose an answer.")}`);
  const res = await candidateAnswer(token, action as "accept" | "decline" | "counter", String(form.get("note") ?? "") || null);
  redirect(`/o/${encodeURIComponent(token)}?${res.ok ? `done=${action}` : `error=${encodeURIComponent(res.error)}`}`);
}
