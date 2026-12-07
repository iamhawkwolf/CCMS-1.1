"use client";
import { ActionForm, type FormAction } from "./action-form";
import { hourLabel, type PrefInput } from "@/lib/portal/prefs";

const HOURS = Array.from({ length: 24 }, (_, h) => h);

/** One person's notification choices: which ways to be reached, quiet hours, and messages to mute. Used in the portal and in the staff profile. */
export function PrefsForm({ action, prefs, whatsappLabel = "WhatsApp", mutable = [] }: { action: FormAction; prefs: PrefInput; whatsappLabel?: string; mutable?: ReadonlyArray<{ key: string; label: string }> }) {
  return (
    <ActionForm action={action} submit="Save" className="grid max-w-xl gap-4">
      <fieldset className="grid gap-2">
        <legend className="h-section mb-1">How should we reach you?</legend>
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="inAppOn" defaultChecked={prefs.inAppOn} /> In the app (the bell)</label>
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="emailOn" defaultChecked={prefs.emailOn} /> Email</label>
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="whatsappOn" defaultChecked={prefs.whatsappOn} /> {whatsappLabel}</label>
      </fieldset>
      <fieldset className="grid gap-2">
        <legend className="h-section mb-1">Quiet hours (Indian time)</legend>
        <p className="dim text-xs">Email and WhatsApp wait until quiet hours end. Leave both empty for none.</p>
        <div className="flex flex-wrap items-center gap-2 text-sm">
          From
          <select className="input" name="quietStart" defaultValue={prefs.quietStart === null ? "" : String(prefs.quietStart)} aria-label="Quiet hours start"><option value="">none</option>{HOURS.map((h) => <option key={h} value={h}>{hourLabel(h)}</option>)}</select>
          to
          <select className="input" name="quietEnd" defaultValue={prefs.quietEnd === null ? "" : String(prefs.quietEnd)} aria-label="Quiet hours end"><option value="">none</option>{HOURS.map((h) => <option key={h} value={h}>{hourLabel(h)}</option>)}</select>
        </div>
      </fieldset>
      {mutable.length > 0 && (
        <fieldset className="grid gap-2">
          <legend className="h-section mb-1">Messages I do not want by email or WhatsApp</legend>
          {mutable.map((m) => <label key={m.key} className="flex items-center gap-2 text-sm"><input type="checkbox" name="muted" value={m.key} defaultChecked={prefs.mutedTemplates.includes(m.key)} /> {m.label}</label>)}
        </fieldset>
      )}
    </ActionForm>
  );
}
