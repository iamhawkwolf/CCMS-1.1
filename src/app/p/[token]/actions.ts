"use server";
import { redirect } from "next/navigation";
import { reviewFromPack } from "@/lib/services/share-pack";

/**
 * A client acting from a shared link. There is no login, so everything is checked here against the signed token: the pack must
 * be live, the candidate must be in it, and only shortlist, reject and interview are possible.
 */
export async function packReview(token: string, profileId: string, form: FormData): Promise<void> {
  const to = String(form.get("to") ?? "");
  const res = await reviewFromPack(token, String(profileId), { to, reason: String(form.get("reason") ?? "") || null, comment: String(form.get("comment") ?? "") || null }, String(form.get("who") ?? "") || null);
  const back = `/p/${encodeURIComponent(token)}?c=${encodeURIComponent(profileId)}`;
  redirect(`${back}&${res.ok ? "done=1" : `error=${encodeURIComponent(res.error)}`}`);
}
