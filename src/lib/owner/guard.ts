// T45: the owner area is for the platform owner only. Everyone else (signed out, a consultant, a customer's admin) gets the same
// "not found" page a made-up address gets, so the area is not even visible. Called at the top of every owner page and every owner action.
import { notFound } from "next/navigation";
import { getCtx, type Ctx } from "@/lib/auth/context";
import { isPlatformOwner } from "@/lib/compliance/platform";

export async function requireOwner(): Promise<Ctx> {
  const ctx = await getCtx();
  if (!ctx || !isPlatformOwner(ctx)) notFound();
  return ctx;
}
