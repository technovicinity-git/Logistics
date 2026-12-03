"use client"

import { PlusIcon } from "lucide-react"
import { useDB, nowISO } from "@/lib/store"
import { reference } from "@/lib/seed"
import { addFxRate } from "@/lib/admin"
import { fmtDate, labelize } from "@/lib/format"
import { Guard, Can } from "@/components/erp/session"
import { PageHeader, Section, StatusBadge, Mono, Money } from "@/components/erp/ui"
import { useRun } from "@/components/erp/actions"
import { useZodForm, ZForm, ZInput, ZSelect, ZSubmit } from "@/components/erp/rhf"
import { isoDate, pick, positive, z } from "@/lib/validation"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"

export function ConfigView() {
  return (
    <Guard cap={["config.tariff.manage", "customs.duty_calc.use", "audit.view"]}>
      <Config />
    </Guard>
  )
}

const Eff = ({ from, to, today }: { from: string; to: string | null; today: string }) => {
  const live = from <= today && (!to || to >= today)
  return <span className="text-xs">{fmtDate(from)} → {to ? fmtDate(to) : "open"} {live ? <StatusBadge value="LIVE" tone="green" label="Live" /> : from > today ? <StatusBadge value="FUTURE" tone="blue" label="Scheduled" /> : <StatusBadge value="EXPIRED" tone="gray" label="Superseded" />}</span>
}

function Config() {
  const db = useDB()
  const today = nowISO().slice(0, 10)
  const fxRows = [...db.fx_rates].sort((a, b) => a.currency.localeCompare(b.currency) || a.type.localeCompare(b.type) || b.valid_from.localeCompare(a.valid_from))
  return (
    <>
      <PageHeader
        eyebrow="Administration"
        title="Tariffs & config"
        description="Every rate the engines use is effective-dated: a change creates a new version with its own start date and closes the old one, so historic jobs always recompute with the rates that applied on their date. Demo values are illustrative, not statutory."
      />
      <div className="grid gap-4 xl:grid-cols-2">
        <Section title="Exchange rates" description="Customs rate drives assessable value; bank rate drives costing" contentClassName="px-0">
          <Table>
            <TableHeader><TableRow><TableHead className="pl-4">Currency</TableHead><TableHead>Type</TableHead><TableHead className="text-right">BDT</TableHead><TableHead className="pr-4">Effective</TableHead></TableRow></TableHeader>
            <TableBody>
              {fxRows.map((f, i) => (
                <TableRow key={i}>
                  <TableCell className="pl-4"><Mono>{f.currency}</Mono></TableCell>
                  <TableCell>{labelize(f.type)}</TableCell>
                  <TableCell className="text-right tabular">{f.rate_bdt.toFixed(2)}</TableCell>
                  <TableCell className="pr-4"><Eff from={f.valid_from} to={f.valid_to} today={today} /></TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
          <Can cap="config.tariff.manage">
            <FxForm />
          </Can>
        </Section>
        <Section title="VAT service codes" description="Mushak 6.3 Section B mapping (FR-FIN-003)" contentClassName="px-0">
          <Table>
            <TableHeader><TableRow><TableHead className="pl-4">Code</TableHead><TableHead>Service</TableHead><TableHead className="text-right">VAT</TableHead><TableHead>VDS</TableHead><TableHead className="pr-4">Effective</TableHead></TableRow></TableHeader>
            <TableBody>
              {db.vat_service_codes.map((v) => (
                <TableRow key={v.code + v.valid_from}>
                  <TableCell className="pl-4"><Mono>{v.code}</Mono></TableCell>
                  <TableCell className="text-xs">{v.description}</TableCell>
                  <TableCell className="text-right tabular">{v.vat_rate}%</TableCell>
                  <TableCell className="text-xs">{v.vds_applicable ? "Yes" : "No"}</TableCell>
                  <TableCell className="pr-4"><Eff from={v.valid_from} to={v.valid_to} today={today} /></TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </Section>
        <Section title="HS tariff lines" description="Customs Tariff schedule used by the duty engine" contentClassName="px-0" className="xl:col-span-2">
          <div className="overflow-x-auto">
            <Table>
              <TableHeader><TableRow><TableHead className="pl-4">HS code</TableHead><TableHead>Description</TableHead><TableHead className="text-right">CD</TableHead><TableHead className="text-right">RD</TableHead><TableHead className="text-right">SD</TableHead><TableHead className="text-right">VAT</TableHead><TableHead className="text-right">AIT</TableHead><TableHead>Permits</TableHead><TableHead className="pr-4">Effective</TableHead></TableRow></TableHeader>
              <TableBody>
                {db.hs_tariffs.map((t) => (
                  <TableRow key={t.id}>
                    <TableCell className="pl-4"><Mono>{t.hs_code}</Mono></TableCell>
                    <TableCell className="max-w-72 truncate text-xs">{t.description}{t.sro ? ` · SRO ${t.sro}` : ""}</TableCell>
                    {[t.cd, t.rd, t.sd, t.vat, t.ait].map((r, i) => <TableCell key={i} className="text-right tabular">{r}%</TableCell>)}
                    <TableCell className="text-xs">{t.permits.join(", ") || "—"}</TableCell>
                    <TableCell className="pr-4"><Eff from={t.valid_from} to={t.valid_to} today={today} /></TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        </Section>
        <Section title="Advance tax (AT) by importer class" contentClassName="px-0">
          <Table>
            <TableHeader><TableRow><TableHead className="pl-4">Class</TableHead><TableHead className="text-right">AT</TableHead><TableHead className="pr-4">Effective</TableHead></TableRow></TableHeader>
            <TableBody>
              {db.at_rates.map((a) => (
                <TableRow key={a.importer_class + a.valid_from}>
                  <TableCell className="pl-4">{labelize(a.importer_class)}<span className="block text-[11px] text-muted-foreground">{a.note}</span></TableCell>
                  <TableCell className="text-right tabular">{a.rate}%</TableCell>
                  <TableCell className="pr-4"><Eff from={a.valid_from} to={a.valid_to} today={today} /></TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </Section>
        <Section title="Port demurrage tariffs" description="Free time and slabs per port (USD per TEU-day)" contentClassName="px-0">
          <Table>
            <TableHeader><TableRow><TableHead className="pl-4">Port</TableHead><TableHead>Free time</TableHead><TableHead className="pr-4">Slabs</TableHead></TableRow></TableHeader>
            <TableBody>
              {db.port_tariffs.map((t) => (
                <TableRow key={t.port_code}>
                  <TableCell className="pl-4"><Mono>{t.port_code}</Mono><span className="block text-[11px] text-muted-foreground">{reference.ports.find((p) => p.code === t.port_code)?.short}</span></TableCell>
                  <TableCell className="text-xs">{t.free_hours ? `${t.free_hours} h` : `${t.free_days} d`}<span className="block text-muted-foreground">{t.basis}</span></TableCell>
                  <TableCell className="pr-4 text-xs">{t.slabs.map((s) => `D${s.from_day}${s.to_day ? `–${s.to_day}` : "+"}: ${s.usd_20 != null ? `$${s.usd_20}/${s.usd_40}` : `$${s.usd_per_kg}/kg`}`).join(" · ")}{t.penal_after_day ? ` · ×${t.penal_multiplier} after D${t.penal_after_day}` : ""}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </Section>
        <Section title="Storage tariffs" description="Warehouse billing basis (FR-WMS-007)" contentClassName="px-0">
          <Table>
            <TableHeader><TableRow><TableHead className="pl-4">Warehouse type</TableHead><TableHead>Basis</TableHead><TableHead className="pr-4 text-right">Rate</TableHead></TableRow></TableHeader>
            <TableBody>
              {reference.storage_rates.map((s, i) => (
                <TableRow key={i}>
                  <TableCell className="pl-4">{labelize(s.warehouse_type)}</TableCell>
                  <TableCell className="text-xs">{labelize(s.basis)}</TableCell>
                  <TableCell className="pr-4 text-right"><Money value={s.rate_bdt} decimals={0} /></TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </Section>
      </div>
    </>
  )
}

/** New exchange-rate version: positive rate, starting after the current version for that currency and type. */
function FxForm() {
  const db = useDB()
  const run = useRun()
  const currencies = [...new Set(db.fx_rates.map((f) => f.currency))]
  const schema = z
    .object({
      currency: pick("Currency"),
      type: z.enum(["CUSTOMS", "BANK"]),
      rate: positive("Rate").max(10_000, "Rate looks too high"),
      from: isoDate("Effective date"),
    })
    .superRefine((v, ctx) => {
      const cur = db.fx_rates.filter((f) => f.currency === v.currency && f.type === v.type).sort((a, b) => b.valid_from.localeCompare(a.valid_from))[0]
      if (cur && v.from <= cur.valid_from) ctx.addIssue({ code: "custom", path: ["from"], message: `Must start after ${cur.valid_from} (the current version)` })
    })
  const form = useZodForm(schema, { currency: "USD", type: "CUSTOMS", rate: Number.NaN, from: "" })
  return (
    <ZForm form={form} className="flex flex-wrap items-start gap-2 border-t px-4 pt-3" onSubmit={async (v) => { if (await run((p) => addFxRate(v.currency, v.type, v.rate, v.from, p), "New FX version scheduled")) form.reset({ ...v, rate: Number.NaN, from: "" }) }}>
      <ZSelect name="currency" size="sm" options={currencies.map((c) => ({ value: c, label: c }))} />
      <ZSelect name="type" size="sm" options={[{ value: "CUSTOMS", label: "Customs" }, { value: "BANK", label: "Bank" }]} />
      <ZInput name="rate" type="number" min={0} step="0.0001" inputMode="decimal" placeholder="Rate" aria-label="Rate in BDT" inputClassName="h-8 w-28" />
      <ZInput name="from" type="date" aria-label="Effective from" inputClassName="h-8 w-40" />
      <ZSubmit size="sm"><PlusIcon /> New version</ZSubmit>
    </ZForm>
  )
}

