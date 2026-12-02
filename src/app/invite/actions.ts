"use server";
import { redirect } from "next/navigation";
import { db } from "@/lib/db";
import { createSession } from "@/lib/auth/session";
import { acceptInvite } from "@/lib/team/service";
import { audit } from "@/lib/audit";
import type { AuthState } from "@/components/auth-form";

/** The invitee chooses a name and password; the invitation decides role, consultancy and client. */
export async function acceptInviteAction(token: string, _: AuthState, form: FormData): Promise<AuthState> {
  const name = String(form.get("name") ?? "");
  const keep = { name };
  const password = String(form.get("password") ?? "");
  if (password !== String(form.get("confirm") ?? "")) return { error: "The two passwords do not match", values: keep };

  const res = await acceptInvite(db, token, { name, password });
  if (!res.ok) return { error: res.error, values: keep };

  const user = await db.user.findUniqueOrThrow({ where: { id: res.userId }, select: { consultancyId: true } });
  await audit(user.consultancyId, res.userId, "team.invite_accept", "User", res.userId);
  await createSession(res.userId);
  redirect(res.role === "CLIENT_USER" ? "/portal" : "/app");
}
