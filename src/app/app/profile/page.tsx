import type { Metadata } from "next";
import { db } from "@/lib/db";
import { requireStaff } from "@/lib/auth/context";
import { ImageUploadForm } from "@/components/business-form";
import { PasswordForm, ProfileForm } from "@/components/profile-forms";
import { Badge, Card, PageHeader } from "@/components/ui";
import { changePassword, removeSignature, saveProfile, signOutEverywhereElse, uploadSignature } from "./actions";

export const metadata: Metadata = { title: "My profile" };

export default async function ProfilePage({ searchParams }: { searchParams: Promise<{ signedOut?: string }> }) {
  const ctx = await requireStaff();
  const { signedOut } = await searchParams;
  const u = await db.user.findUniqueOrThrow({ where: { id: ctx.userId }, select: { name: true, email: true, phone: true, signatureKey: true } });
  return (
    <>
      <PageHeader eyebrow="Account" title="My profile">
        <Badge tone="dim">{ctx.role === "ADMIN" ? "Admin" : "Consultant"}</Badge>
      </PageHeader>
      <div className="grid gap-5 xl:grid-cols-[2fr_1fr]">
        <div className="grid content-start gap-5">
          <Card><h2 className="h-section mb-3">Your details</h2><ProfileForm action={saveProfile} initial={{ name: u.name, phone: u.phone?.replace(/^91/, "") ?? "" }} email={u.email} /></Card>
          <Card>
            <h2 className="h-section">Signature</h2>
            <p className="dim mb-4 mt-1 text-sm">Printed on letters you sign, such as offers and experience letters. Only you and your admins can see this image. PNG, JPEG or WebP, up to 512 KB; a dark signature on a white or transparent background works best.</p>
            {u.signatureKey && (
              <div className="glass-flat mb-4 flex min-h-24 items-center justify-center bg-white p-4">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={`/api/signature/${ctx.userId}?v=${encodeURIComponent(u.signatureKey)}`} alt="Your signature" style={{ maxHeight: 80, maxWidth: "100%" }} />
              </div>
            )}
            <ImageUploadForm action={uploadSignature} label={u.signatureKey ? "Replace signature" : "Upload signature"} hint="The file type is checked by its content, not its name." button={u.signatureKey ? "Replace" : "Upload"} />
            {u.signatureKey && <form action={removeSignature} className="mt-3"><button className="btn btn-sm" type="submit">Remove signature</button></form>}
          </Card>
        </div>
        <div className="grid content-start gap-5">
          <Card><h2 className="h-section mb-3">Password</h2><PasswordForm action={changePassword} disabledReason={ctx.isDemo ? "The demo account's password cannot be changed." : undefined} /><p className="faint mt-3 text-xs">Changing your password signs you out everywhere else.</p></Card>
          <Card>
            <h2 className="h-section">Other devices</h2>
            <p className="dim mb-3 mt-1 text-sm">Lost a phone or used a shared computer? End every other sign-in of yours. This browser stays signed in.</p>
            {signedOut === "1" && <p role="status" className="badge b-green mb-3" style={{ textTransform: "none" }}>Signed out everywhere else</p>}
            <form action={signOutEverywhereElse}><button className="btn btn-sm" type="submit">Sign out other devices</button></form>
          </Card>
        </div>
      </div>
    </>
  );
}
