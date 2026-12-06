"use client"

import { useMemo } from "react"
import { CheckCircle2Icon, XCircleIcon } from "lucide-react"
import { useDB } from "@/lib/store"
import { reference } from "@/lib/seed"
import { DEMO_NOW } from "@/lib/clock"
import { computeDuty, resolveRates, tariffOn } from "@/lib/duty"
import { labelize, pct, usd } from "@/lib/format"
import type { DutyRates, ImporterClass } from "@/lib/types"
import { Guard } from "@/components/erp/session"
import { PageHeader, Section, Money, Callout, KV, Mono } from "@/components/erp/ui"
import { DutyTable } from "@/components/erp/duty-table"
import { Input } from "@/components/ui/input"
import { useZodForm, ZForm, ZInput, ZSelect } from "@/components/erp/rhf"
import { money, num, pick, positive, z } from "@/lib/validation"
import { Controller } from "react-hook-form"
import { Label } from "@/components/ui/label"
import { Switch } from "@/components/ui/switch"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"

export function DutyCalculatorView() {
  return (
    <Guard cap="customs.duty_calc.use" module="M4">
      <Calculator />
    </Guard>
  )
}

const CLASSES: ImporterClass[] = ["COMMERCIAL", "MANUFACTURER", "BONDED_EOU", "FTZ", "SRO_EXEMPT"]
const LAYERS: (keyof DutyRates)[] = ["cd", "rd", "sd", "vat", "at", "ait"]

const rate = (k: string) => num(k.toUpperCase()).min(0, `${k.toUpperCase()} can’t be negative`).max(500, `${k.toUpperCase()} can be at most 500 %`)
const calcSchema = z.object({
  hs: pick("HS code"),
  cls: z.enum(["COMMERCIAL", "MANUFACTURER", "BONDED_EOU", "FTZ", "SRO_EXEMPT"]),
  fob: positive("FOB").max(1e9, "FOB is too large"),
  freight: money("Freight"),
  ins: z.string().regex(/^(\d+(\.\d{1,2})?)?$/, "Enter USD (up to 2 decimals) or leave blank"),
  fx: num("Customs FX").min(50, "FX looks too low (min 50)").max(500, "FX looks too high (max 500)"),
  override: z.boolean(),
  manual: z.object({ cd: rate("cd"), rd: rate("rd"), sd: rate("sd"), vat: rate("vat"), at: rate("at"), ait: rate("ait") }),
})

function Calculator() {
  const db = useDB()
  const today = DEMO_NOW.toISOString().slice(0, 10)
  const tariffs = useMemo(() => db.hs_tariffs.filter((t) => t.valid_from <= today && today <= t.valid_to), [db.hs_tariffs, today])
  const customsFx = db.fx_rates.find((f) => f.currency === "USD" && f.type === "CUSTOMS")?.rate_bdt ?? 122
  const form = useZodForm(
    calcSchema,
    { hs: tariffs.find((t) => t.hs_code === "85166000")?.hs_code ?? tariffs[0]?.hs_code ?? "", cls: "COMMERCIAL", fob: Number.NaN, freight: Number.NaN, ins: "100", fx: customsFx, override: false, manual: { cd: 25, rd: 5, sd: 20, vat: 15, at: 7.5, ait: 5 } },
    "onChange",
  )
  const values = form.watch()
  const parsed = calcSchema.safeParse(values)
  const hs = String(values.hs ?? "")
  const cls = (values.cls ?? "COMMERCIAL") as ImporterClass
  const override = !!values.override

  const tariff = tariffOn(db.hs_tariffs, hs, today)
  const resolved = tariff ? resolveRates(tariff, db.at_rates, cls, today) : null
  const v = parsed.success ? parsed.data : null
  const rates: DutyRates | null = v ? (v.override || !resolved ? v.manual : resolved) : null
  const r = v && rates ? computeDuty({ fob: v.fob, freight: v.freight, insurance: v.ins === "" ? null : Number(v.ins), fx: v.fx, rates }) : null
  const valuePerKgHint = tariff?.min_value_usd_per_kg

  const golden = reference.golden_tests.map((t) => {
    const got = computeDuty({ ...t.input, insurance: t.input.insurance })
    const fields = Object.entries(t.expected).map(([k, v]) => ({ k, want: v, got: got[k as keyof typeof got] as number, ok: Math.abs((got[k as keyof typeof got] as number) - v) < 0.005 }))
    return { t, fields, ok: fields.every((f) => f.ok) }
  })

  return (
    <>
      <PageHeader
        eyebrow="M4 · Customs"
        steps="Step 11"
        title="Duty calculator"
        description="Six-layer import duty cascade (CD → RD → SD → VAT → AT → AIT) on the assessable value, with rates from the effective-dated tariff master and AT by importer class. Arithmetic is done in integer paisa with half-up rounding, so results match customs to the poisha (FR-CUS-001/002)."
      />
      <div className="grid gap-4 xl:grid-cols-[minmax(0,400px)_1fr]">
        <Section title="Inputs">
          <ZForm form={form} onSubmit={() => undefined} className="grid gap-3">
            <ZSelect
              name="hs"
              label="HS code"
              options={tariffs.map((t) => ({ value: t.hs_code, label: `${t.hs_code} · ${t.description}` }))}
              hint={tariff ? `Effective ${tariff.valid_from} → ${tariff.valid_to}${tariff.sro ? ` · ${tariff.sro}` : ""}${tariff.permits.length ? ` · permits: ${tariff.permits.join(", ")}` : ""}` : undefined}
            />
            <ZSelect name="cls" label="Importer class (drives AT)" options={CLASSES.map((c) => ({ value: c, label: labelize(c) }))} />
            <div className="grid grid-cols-2 gap-3">
              <ZInput name="fob" label="FOB (USD)" type="number" min={0} inputClassName="tabular" placeholder="e.g. 10000" />
              <ZInput name="freight" label="Freight (USD)" type="number" min={0} inputClassName="tabular" placeholder="e.g. 600" />
              <ZInput name="ins" label="Insurance (USD)" inputMode="decimal" placeholder="Blank = 1 % notional" transform={(x) => x.replace(/[^\d.]/g, "")} />
              <ZInput name="fx" label="Customs FX (BDT/USD)" type="number" min={0} step="0.01" inputClassName="tabular" />
            </div>
            <Controller
              control={form.control}
              name="override"
              render={({ field }) => (
                <label className="flex items-center gap-2 pt-1 text-sm">
                  <Switch
                    checked={!!field.value}
                    onCheckedChange={(on) => {
                      if (on && resolved) form.setValue("manual", { cd: resolved.cd, rd: resolved.rd, sd: resolved.sd, vat: resolved.vat, at: resolved.at, ait: resolved.ait }, { shouldValidate: true })
                      field.onChange(on)
                    }}
                  />{" "}
                  Override rates (advance ruling / SRO)
                </label>
              )}
            />
            <div className="grid grid-cols-6 gap-1.5">
              {LAYERS.map((k) =>
                override ? (
                  <ZInput key={k} name={`manual.${k}`} label={<span className="text-[11px] uppercase">{k}</span>} type="number" min={0} step="0.01" inputClassName="h-8 px-1.5 text-right tabular" aria-label={`${k.toUpperCase()} rate %`} />
                ) : (
                  <div key={k} className="grid gap-1.5">
                    <Label className="text-[11px] uppercase">{k}</Label>
                    <Input className="h-8 px-1.5 text-right tabular" disabled value={resolved ? resolved[k] : ""} aria-label={`${k.toUpperCase()} rate %`} />
                  </div>
                ),
              )}
            </div>
            {resolved && !override && <p className="text-xs text-muted-foreground">AT from {resolved.at_source}</p>}
          </ZForm>
        </Section>

        {!r ? (
          <Callout tone="info" title="Enter the shipment values">Fill in the HS code, FOB and freight. The duty is calculated as soon as every input is valid.</Callout>
        ) : (
        <div className="space-y-4">
          {r.small_consignment_exempt && <Callout tone="good" title="Small consignment: duty-free">Assessable value is at or below Tk 4,000 (Customs Act s.18(1)).</Callout>}
          {r.insurance_notional && <Callout tone="info" title="Insurance not declared">A notional 1 % of FOB ({usd(r.insurance_used)}) was added to CIF.</Callout>}
          {valuePerKgHint && <p className="text-xs text-muted-foreground">Price-verification floor for this line: {usd(valuePerKgHint)} per kg.</p>}
          <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
            <Tile label="Total payable at border" value={<Money value={r.border_cash_bdt} />} strong />
            <Tile label="Total tax incidence" value={pct(r.tti_pct, 2)} />
            <Tile label="Permanent cost (CD+RD+SD)" value={<Money value={r.permanent_cost_bdt} />} />
            <Tile label="Recoverable (VAT/AT/AIT)" value={<Money value={r.recoverable_bdt} />} hint="Claimable as input credit / advance tax" />
          </div>
          <Section title="Cascade" contentClassName="px-0">
            <DutyTable r={r} rates={rates ?? undefined} />
          </Section>
          <Section title="Landed cost">
            <KV
              cols={3}
              items={[
                ["CIF (BDT)", <Money key="c" value={r.cif_bdt} />],
                ["+ Permanent duties", <Money key="p" value={r.permanent_cost_bdt} />],
                ["= Landed cost (excl. recoverables)", <Money key="l" value={r.landed_cost_bdt} className="font-semibold" />],
              ]}
            />
          </Section>
        </div>
        )}
      </div>

      <Section title="Golden tests" description="SRS §5 acceptance cases: the engine must reproduce these to the poisha" className="mt-4" contentClassName="px-0">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead className="pl-4">Case</TableHead>
              {["av_bdt", "cd", "rd", "sd", "vat", "at", "ait", "total", "tti_pct"].map((k) => (
                <TableHead key={k} className="text-right">{k === "av_bdt" ? "AV" : k === "tti_pct" ? "TTI %" : k.toUpperCase()}</TableHead>
              ))}
              <TableHead className="pr-4">Result</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {golden.map(({ t, fields, ok }) => (
              <TableRow key={t.id}>
                <TableCell className="pl-4"><Mono className="font-semibold">{t.id}</Mono> <span className="text-xs text-muted-foreground">{t.name}</span></TableCell>
                {fields.map((f) => (
                  <TableCell key={f.k} className={f.ok ? "text-right text-xs tabular" : "text-right text-xs font-medium text-red-700 tabular"} title={`expected ${f.want}`}>
                    {f.got.toLocaleString("en-IN", { minimumFractionDigits: f.k === "tti_pct" ? 2 : 2, maximumFractionDigits: 2 })}
                  </TableCell>
                ))}
                <TableCell className="pr-4">
                  {ok ? (
                    <span className="inline-flex items-center gap-1 text-sm font-medium text-emerald-700"><CheckCircle2Icon className="size-4" /> Pass</span>
                  ) : (
                    <span className="inline-flex items-center gap-1 text-sm font-medium text-red-700"><XCircleIcon className="size-4" /> Fail</span>
                  )}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </Section>
    </>
  )
}

function Tile({ label, value, hint, strong }: { label: string; value: React.ReactNode; hint?: string; strong?: boolean }) {
  return (
    <div className={strong ? "rounded-xl border border-primary/30 bg-primary/5 p-3" : "rounded-xl border bg-card p-3"}>
      <div className="text-xs text-muted-foreground">{label}</div>
      <div className={strong ? "mt-1 text-lg font-semibold text-primary tabular" : "mt-1 text-lg font-semibold tabular"}>{value}</div>
      {hint && <div className="text-[11px] text-muted-foreground">{hint}</div>}
    </div>
  )
}
