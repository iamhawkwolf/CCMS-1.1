// The platform owner is whoever runs the product, not a consultancy admin: the person who keeps the statutory rule library
// right for everybody. They are named in PLATFORM_ADMIN_EMAILS (comma separated). With nothing set, nobody can edit the library.
import type { Role } from "@prisma/client";

export function platformOwnerEmails(env: string | undefined = process.env.PLATFORM_ADMIN_EMAILS): string[] {
  return (env ?? "").split(/[,;\s]+/).map((e) => e.trim().toLowerCase()).filter(Boolean);
}

/** An admin whose sign-in email is on the platform owner list. */
export function isPlatformOwner(user: { email: string; role: Role }, env?: string): boolean {
  return user.role === "ADMIN" && platformOwnerEmails(env).includes(user.email.trim().toLowerCase());
}
