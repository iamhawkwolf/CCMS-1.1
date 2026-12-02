"use client";
import { useActionState, type ReactNode } from "react";
import { STATES } from "@/lib/compliance/rules";
import type { BusinessFormState, UploadFormState } from "@/app/app/settings/account/actions";

type Values = Record<string, string | null | undefined>;

function F({ label, name, hint, error, children }: { label: string; name: string; hint?: string; error?: string; children: ReactNode }) {
  return (
    <label className="field" htmlFor={name}>
      <span>{label}</span>
      {children}
      {error ? <span role="alert" className="text-xs font-semibold" style={{ color: "var(--red-ink, var(--red))" }}>{error}</span> : hint ? <span className="faint text-xs font-normal">{hint}</span> : null}
    </label>
  );
}

/** All the business-detail sections in one form, so one Save covers them and errors show beside their field. */
export function BusinessForm({ initial, action }: { initial: Values; action: (s: BusinessFormState, f: FormData) => Promise<BusinessFormState> }) {
  const [state, formAction, pending] = useActionState(action, undefined);
  const v = (k: string) => state?.values?.[k] ?? initial[k] ?? "";
  const e = state?.errors ?? {};
  const input = (name: string, extra: Record<string, unknown> = {}) => <input id={name} className="input" name={name} defaultValue={v(name)} aria-invalid={e[name] ? true : undefined} {...extra} />;

  return (
    <form action={formAction} className="grid gap-6" key={state?.saved ? "saved" : "edit"}>
      <section className="grid gap-4 sm:grid-cols-2" aria-labelledby="biz-h">
        <h3 id="biz-h" className="h-section sm:col-span-2">Business details</h3>
        <F label="Consultancy name" name="name" error={e.name}>{input("name", { required: true })}</F>
        <F label="State" name="state" error={e.state} hint="Decides CGST + SGST or IGST on invoices">
          <select id="state" className="input" name="state" defaultValue={v("state")}>
            <option value="">Not set</option>
            {Object.entries(STATES).map(([c, n]) => <option key={c} value={c}>{n}</option>)}
          </select>
        </F>
        <F label="GSTIN" name="gstin" error={e.gstin} hint="15 characters, for example 29ABCDE1234F1Z5">{input("gstin", { autoCapitalize: "characters" })}</F>
        <F label="PAN" name="pan" error={e.pan} hint="10 characters, for example ABCDE1234F">{input("pan", { autoCapitalize: "characters" })}</F>
        <div className="sm:col-span-2"><F label="Address" name="address" error={e.address}>{input("address")}</F></div>
        <F label="Contact email" name="contactEmail" error={e.contactEmail} hint="Shown on invoices and documents">{input("contactEmail", { type: "email" })}</F>
        <F label="Contact phone" name="contactPhone" error={e.contactPhone}>{input("contactPhone", { type: "tel" })}</F>
      </section>

      <section id="payment" className="grid gap-4 sm:grid-cols-2" aria-labelledby="pay-h">
        <h3 id="pay-h" className="h-section sm:col-span-2">Where clients pay you</h3>
        <F label="Account holder name" name="bankAccountName" error={e.bankAccountName}>{input("bankAccountName")}</F>
        <F label="Bank name" name="bankName" error={e.bankName}>{input("bankName")}</F>
        <F label="Account number" name="bankAccountNo" error={e.bankAccountNo}>{input("bankAccountNo", { inputMode: "numeric", autoComplete: "off" })}</F>
        <F label="IFSC" name="bankIfsc" error={e.bankIfsc} hint="For example HDFC0001234">{input("bankIfsc", { autoCapitalize: "characters", autoComplete: "off" })}</F>
        <F label="UPI ID" name="upiId" error={e.upiId} hint="For example acme@okhdfc">{input("upiId", { autoComplete: "off" })}</F>
      </section>

      <section className="grid gap-4 sm:grid-cols-2" aria-labelledby="col-h">
        <h3 id="col-h" className="h-section sm:col-span-2">Brand colour</h3>
        <F label="Accent colour" name="brandColor" error={e.brandColor} hint="Used as a thin accent on share links and the client portal. Leave blank to use the standard blue.">
          <div className="flex items-center gap-2">
            {input("brandColor", { placeholder: "#458eec", maxLength: 7 })}
            <span aria-hidden className="h-8 w-8 shrink-0 rounded-md border" style={{ background: /^#[0-9a-f]{6}$/i.test(v("brandColor")) ? v("brandColor") : "transparent", borderColor: "var(--line-strong)" }} />
          </div>
        </F>
      </section>

      <div className="flex flex-wrap items-center gap-3">
        <button className="btn btn-primary" type="submit" disabled={pending}>{pending ? "Saving…" : "Save details"}</button>
        {state?.saved && <span role="status" className="badge b-green" style={{ textTransform: "none" }}>Saved</span>}
        {state?.errors && <span role="alert" className="badge b-red" style={{ textTransform: "none" }}>Fix the highlighted fields and save again</span>}
      </div>
    </form>
  );
}

/** One image upload (logo or signature). The server checks the real file type; the accept list only helps the file picker. */
export function ImageUploadForm({ action, label, hint, button }: { action: (s: UploadFormState, f: FormData) => Promise<UploadFormState>; label: string; hint: string; button: string }) {
  const [state, formAction, pending] = useActionState(action, undefined);
  return (
    <form action={formAction} encType="multipart/form-data" className="grid gap-3">
      <label className="field">
        <span>{label}</span>
        <input className="input" name="file" type="file" accept="image/png,image/jpeg,image/webp" required />
        <span className="faint text-xs font-normal">{hint}</span>
      </label>
      {state?.error && <p role="alert" className="badge b-red" style={{ textTransform: "none" }}>{state.error}</p>}
      {state?.saved && <p role="status" className="badge b-green" style={{ textTransform: "none" }}>Saved</p>}
      <div><button className="btn btn-sm" type="submit" disabled={pending}>{pending ? "Uploading…" : button}</button></div>
    </form>
  );
}
