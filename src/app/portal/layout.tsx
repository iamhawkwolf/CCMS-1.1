import { db } from "@/lib/db";
import { requireClientUser } from "@/lib/auth/context";
import { BrandMark } from "@/components/brand-mark";
import { logoSrc, safeBrandColor } from "@/lib/account/logo";
import { DemoBanner } from "@/components/demo-banner";
import { signOut } from "../actions-auth";

export default async function PortalLayout({ children }: { children: React.ReactNode }) {
  const ctx = await requireClientUser();
  const [client, brand] = await Promise.all([
    db.client.findUniqueOrThrow({ where: { id: ctx.clientId }, select: { name: true } }),
    db.consultancy.findUniqueOrThrow({ where: { id: ctx.consultancyId }, select: { id: true, logoKey: true, logoUpdatedAt: true, brandColor: true } }),
  ]);
  const accent = safeBrandColor(brand.brandColor);
  return (
    <div className="frame">
      {ctx.isDemo && <DemoBanner canReset={false} />}
      <header className="mb-7 flex items-center justify-between gap-3" style={accent ? { borderTop: `4px solid ${accent}`, paddingTop: ".9rem" } : undefined}>
        <div className="flex items-center gap-3">
          <BrandMark src={logoSrc(brand)} name={ctx.consultancyName} size={40} />
          <span className="leading-tight">
            <span className="block font-semibold tracking-tight">{ctx.consultancyName}</span>
            <span className="faint block text-xs">for {client.name}</span>
          </span>
        </div>
        <form action={signOut}><button className="btn btn-sm" type="submit">Sign out</button></form>
      </header>
      <div className="mx-auto max-w-5xl">{children}</div>
    </div>
  );
}
