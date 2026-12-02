import type { Metadata } from "next";
import { db } from "@/lib/db";
import { requireCan } from "@/lib/auth/context";
import { logoSrc } from "@/lib/account/logo";
import { loadSetup } from "@/lib/account/server";
import { BusinessForm, ImageUploadForm } from "@/components/business-form";
import { BrandMark } from "@/components/brand-mark";
import { Badge, Card, PageHeader } from "@/components/ui";
import { SetupChecklist } from "@/components/setup-checklist";
import { removeLogo, saveBusiness, uploadLogo } from "./actions";

export const metadata: Metadata = { title: "Consultancy profile" };

export default async function AccountPage() {
  const ctx = await requireCan("settings.manage");
  const [c, { steps, progress }] = await Promise.all([db.consultancy.findUniqueOrThrow({ where: { id: ctx.consultancyId } }), loadSetup(ctx.consultancyId)]);
  const logo = logoSrc(c);

  return (
    <>
      <PageHeader eyebrow="Settings" title="Consultancy profile" back="/app/settings" />
      <div className="grid gap-5 xl:grid-cols-[2fr_1fr]">
        <div className="grid content-start gap-5">
          <Card><BusinessForm action={saveBusiness} initial={{ name: c.name, state: c.state, gstin: c.gstin, pan: c.pan, address: c.address, contactEmail: c.contactEmail, contactPhone: c.contactPhone, bankAccountName: c.bankAccountName, bankName: c.bankName, bankAccountNo: c.bankAccountNo, bankIfsc: c.bankIfsc, upiId: c.upiId, brandColor: c.brandColor }} /></Card>
        </div>

        <div className="grid content-start gap-5">
          <Card className="scroll-mt-6" >
            <div id="branding" />
            <h2 className="h-section">Logo</h2>
            <p className="dim mb-4 mt-1 text-sm">Clients see it on invoices, share links and the client portal. PNG, JPEG or WebP, up to 1 MB. A wide logo on a plain or transparent background works best.</p>
            <div className="glass-flat mb-4 flex min-h-24 items-center justify-center p-4">
              <BrandMark src={logo} name={c.name} size={56} />
            </div>
            {!logo && <p className="faint mb-3 text-xs">No logo yet, so the Banyanroot mark is shown instead.</p>}
            <ImageUploadForm action={uploadLogo} label={logo ? "Replace logo" : "Upload logo"} hint="The file type is checked by its content, not its name." button={logo ? "Replace" : "Upload"} />
            {logo && <form action={removeLogo} className="mt-3"><button className="btn btn-sm" type="submit">Remove logo</button></form>}
          </Card>

          <Card>
            <div className="flex items-center justify-between gap-2">
              <h2 className="h-section">Setup</h2>
              <Badge tone={progress.complete ? "green" : "blue"}>{progress.done} of {progress.total}</Badge>
            </div>
            <SetupChecklist steps={steps} />
          </Card>
        </div>
      </div>
    </>
  );
}
