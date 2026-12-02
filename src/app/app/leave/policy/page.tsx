import type { Metadata } from "next";
import { db } from "@/lib/db";
import { clientScope, requireStaff } from "@/lib/auth/context";
import { can } from "@/lib/auth/permissions";
import { moduleOn } from "@/lib/hr/gate";
import { isoDate, utcDate } from "@/lib/hr/dates";
import { ACCRUAL_LABEL, WEEKDAY } from "@/lib/hr/leave";
import { configFor, typesFor } from "@/lib/hr/leave-service";
import { istToday } from "@/lib/time";
import { ActionForm } from "@/components/action-form";
import { LeaveTabs } from "@/components/leave-tabs";
import { ModuleOff, PeopleTabs } from "@/components/people-tabs";
import { Badge, Card, Empty, Field, PageHeader, fmtDate } from "@/components/ui";
import { addHolidaysAction, copyHolidaysAction, deleteHolidayAction, fixedHolidaysAction, removeTypeAction, saveSettingsAction, saveTypeAction, useStandardTypesAction } from "../actions";

export const metadata: Metadata = { title: "Leave policy and holidays" };

type TypeView = Awaited<ReturnType<typeof typesFor>>[number];

export default async function LeavePolicy({ searchParams }: { searchParams: Promise<{ client?: string; year?: string }> }) {
  const ctx = await requireStaff();
  if (!(await moduleOn(ctx, "leave"))) return <ModuleOff name="Leave and holidays" />;
  const sp = await searchParams;
  const canManage = can(ctx.role, "employees.manage");
  const clients = await db.client.findMany({ where: { ...clientScope(ctx), active: true }, orderBy: { name: "asc" }, select: { id: true, name: true, state: true } });
  const chosen = clients.find((c) => c.id === sp.client) ?? clients[0];
  const thisYear = istToday(new Date()).getUTCFullYear();
  const year = Number(sp.year) >= 2020 && Number(sp.year) <= 2100 ? Number(sp.year) : thisYear;
  const [cfg, types, holidays] = chosen
    ? await Promise.all([configFor(db, chosen.id), typesFor(db, chosen.id, false), db.holiday.findMany({ where: { clientId: chosen.id, date: { gte: utcDate(year, 1, 1), lte: utcDate(year, 12, 31) } }, orderBy: { date: "asc" } })])
    : [null, [] as TypeView[], []];

  return (
    <>
      <PageHeader eyebrow="People" title="Leave policy and holidays" />
      <PeopleTabs ctx={ctx} active="leave" />
      <LeaveTabs active="policy" client={chosen?.id} />
      {!chosen || !cfg ? <Empty title="No clients yet" hint="Add a client first." /> : (
        <div className="grid gap-5">
          <Card>
            <form className="flex flex-wrap items-center gap-2" action="/app/leave/policy">
              <select className="input" style={{ maxWidth: "16rem" }} name="client" defaultValue={chosen.id} aria-label="Client">{clients.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select>
              <button className="btn btn-sm" type="submit">Show</button>
              <span className="faint text-xs">State: {chosen.state}</span>
            </form>
          </Card>

          <Card>
            <h2 className="h-section mb-3">Leave year and weekly offs</h2>
            {canManage ? (
              <ActionForm action={saveSettingsAction.bind(null, chosen.id)} submit="Save" key={`${chosen.id}${cfg.yearStartMonth}${cfg.weekOffs.join()}`}>
                <div className="grid gap-4 sm:grid-cols-2">
                  <Field label="The leave year runs"><select className="input" name="yearStartMonth" defaultValue={String(cfg.yearStartMonth)}><option value="1">January to December</option><option value="4">April to March</option></select></Field>
                  <fieldset className="text-sm"><legend className="faint mb-1 text-xs">Weekly off days</legend><div className="flex flex-wrap gap-3">{WEEKDAY.map((w, i) => <label key={w} className="flex items-center gap-1.5"><input type="checkbox" name="weekOff" value={i} defaultChecked={cfg.weekOffs.includes(i)} /> {w.slice(0, 3)}</label>)}</div></fieldset>
                </div>
                <p className="faint text-xs">Weekly offs and holidays are not counted as leave days. Changing the year start affects the next grants, not what is already in the ledger.</p>
              </ActionForm>
            ) : <p className="dim text-sm">Leave year starts in {cfg.yearStartMonth === 4 ? "April" : "January"}. Weekly offs: {cfg.weekOffs.map((n) => WEEKDAY[n]).join(", ")}.</p>}
          </Card>

          <Card>
            <h2 className="h-section mb-1">Leave types</h2>
            <p className="dim mb-3 text-sm">Each type has days per year, whether they come all at once or a twelfth a month, how much carries to the next year, and an optional cap on the balance. Unpaid types have no balance.</p>
            {types.length === 0 ? (
              <div className="mb-3"><p className="faint mb-2 text-sm">No leave types yet.</p>{canManage && <form action={useStandardTypesAction.bind(null, chosen.id)}><button className="btn btn-sm btn-primary" type="submit">Start with casual 12, sick 7, earned 15 and unpaid</button></form>}</div>
            ) : (
              <ul className="mb-4 grid gap-2">
                {types.map((t) => (
                  <li key={t.id} className="glass-flat p-3 text-sm">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div><strong>{t.name}</strong> <span className="faint">({t.code})</span> {!t.active && <Badge tone="dim">Switched off</Badge>}{!t.paid && <> <Badge tone="dim">Unpaid</Badge></>}</div>
                      <span className="faint text-xs">{t.paid ? `${Number(t.annualDays)} days a year · ${ACCRUAL_LABEL[t.accrual]} · carry ${Number(t.carryForwardMax)}${t.maxBalance !== null ? ` · cap ${Number(t.maxBalance)}` : ""}` : "No balance"}</span>
                    </div>
                    {canManage && (
                      <div className="mt-2 flex flex-wrap items-start gap-4 text-xs">
                        <details><summary className="cursor-pointer underline">Edit</summary><div className="mt-2"><TypeForm clientId={chosen.id} t={t} /></div></details>
                        <form action={removeTypeAction.bind(null, t.id)}><button className="underline" type="submit">Remove</button></form>
                      </div>
                    )}
                  </li>
                ))}
              </ul>
            )}
            {canManage && <details><summary className="btn btn-sm">Add a leave type</summary><div className="mt-3"><TypeForm clientId={chosen.id} /></div></details>}
          </Card>

          <Card>
            <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
              <h2 className="h-section">Holidays {year}</h2>
              <div className="flex items-center gap-2 text-sm">
                <a className="btn btn-sm" href={`/app/leave/policy?client=${chosen.id}&year=${year - 1}`}>{year - 1}</a>
                <a className="btn btn-sm" href={`/app/leave/policy?client=${chosen.id}&year=${year + 1}`}>{year + 1}</a>
              </div>
            </div>
            {holidays.length === 0 ? <p className="faint mb-3 text-sm">No holidays for {year} yet.</p> : (
              <ul className="mb-4 grid gap-1.5 text-sm sm:grid-cols-2">
                {holidays.map((h) => <li key={h.id} className="glass-flat flex items-center justify-between gap-2 p-2"><span><strong>{h.name}</strong> <span className="faint">· {fmtDate(h.date)}, {["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"][h.date.getUTCDay()]}</span></span>{canManage && <form action={deleteHolidayAction.bind(null, h.id)}><button className="faint text-xs underline" type="submit">Remove</button></form>}</li>)}
              </ul>
            )}
            {canManage && (
              <div className="grid gap-4">
                <ActionForm action={addHolidaysAction.bind(null, chosen.id)} submit="Add holidays" resetOnOk>
                  <Field label="Paste holidays" hint="One per line: date | name, like 2026-11-08 | Diwali"><textarea className="input font-mono" name="text" rows={5} placeholder={`${year}-11-08 | Diwali`} /></Field>
                </ActionForm>
                <div className="flex flex-wrap items-start gap-6">
                  <ActionForm action={fixedHolidaysAction.bind(null, chosen.id)} submit="Add fixed-date holidays" className="flex flex-wrap items-end gap-2">
                    <Field label="Year" hint="Republic Day, May Day, Independence Day, Gandhi Jayanti, Christmas and a few state days"><input className="input" style={{ maxWidth: "7rem" }} name="year" type="number" defaultValue={year} /></Field>
                  </ActionForm>
                  {clients.length > 1 && (
                    <ActionForm action={copyHolidaysAction.bind(null, chosen.id)} submit="Copy" className="flex flex-wrap items-end gap-2">
                      <Field label={`Copy ${year} from`}><select className="input" name="from" defaultValue="">{<option value="" disabled>Another client</option>}{clients.filter((c) => c.id !== chosen.id).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></Field>
                      <input type="hidden" name="year" value={year} />
                    </ActionForm>
                  )}
                </div>
                <p className="faint text-xs">Festival dates (Diwali, Holi, Eid, Pongal and so on) change every year and by state, so they are not filled in for you: add them from the official list for {chosen.state}.</p>
              </div>
            )}
          </Card>
        </div>
      )}
    </>
  );
}

function TypeForm({ clientId, t }: { clientId: string; t?: TypeView }) {
  return (
    <ActionForm action={saveTypeAction.bind(null, clientId, t?.id ?? null)} submit={t ? "Save" : "Add leave type"} resetOnOk={!t}>
      <div className="grid gap-3 sm:grid-cols-3">
        <Field label="Short code"><input className="input" name="code" required maxLength={6} defaultValue={t?.code ?? ""} placeholder="CL" /></Field>
        <Field label="Name"><input className="input" name="name" required maxLength={40} defaultValue={t?.name ?? ""} placeholder="Casual leave" /></Field>
        <Field label="Days a year"><input className="input" name="annualDays" inputMode="decimal" defaultValue={t ? String(Number(t.annualDays)) : "12"} /></Field>
        <Field label="Credited"><select className="input" name="accrual" defaultValue={t?.accrual ?? "UPFRONT"}><option value="UPFRONT">{ACCRUAL_LABEL.UPFRONT}</option><option value="MONTHLY">{ACCRUAL_LABEL.MONTHLY}</option></select></Field>
        <Field label="Carry forward up to (days)"><input className="input" name="carryForwardMax" inputMode="decimal" defaultValue={t ? String(Number(t.carryForwardMax)) : "0"} /></Field>
        <Field label="Balance cap (days)" hint="Empty for no cap"><input className="input" name="maxBalance" inputMode="decimal" defaultValue={t?.maxBalance !== null && t?.maxBalance !== undefined ? String(Number(t.maxBalance)) : ""} /></Field>
      </div>
      <div className="flex flex-wrap gap-4 text-sm">
        <label className="flex items-center gap-2"><input type="checkbox" name="paid" defaultChecked={t?.paid ?? true} /> Paid leave with a balance</label>
        {t && <label className="flex items-center gap-2"><input type="checkbox" name="active" defaultChecked={t.active} /> In use</label>}
      </div>
    </ActionForm>
  );
}
