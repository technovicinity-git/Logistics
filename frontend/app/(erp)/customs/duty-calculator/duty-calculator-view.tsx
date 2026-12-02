"use client"

import { useMemo, useState } from "react"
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
import { Label } from "@/components/ui/label"
import { Switch } from "@/components/ui/switch"
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select"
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

function Calculator() {
  const db = useDB()
  const today = DEMO_NOW.toISOString().slice(0, 10)
  const tariffs = useMemo(() => db.hs_tariffs.filter((t) => t.valid_from <= today && today <= t.valid_to), [db.hs_tariffs, today])
  const customsFx = db.fx_rates.find((f) => f.currency === "USD" && f.type === "CUSTOMS")?.rate_bdt ?? 122
  const [hs, setHs] = useState(tariffs.find((t) => t.hs_code === "85166000")?.hs_code ?? tariffs[0]?.hs_code ?? "")
  const [cls, setCls] = useState<ImporterClass>("COMMERCIAL")
  const [fob, setFob] = useState(10000)
  const [freight, setFreight] = useState(600)
  const [ins, setIns] = useState<string>("100")
  const [fx, setFx] = useState(customsFx)
  const [override, setOverride] = useState(false)
  const [manual, setManual] = useState<DutyRates>({ cd: 25, rd: 5, sd: 20, vat: 15, at: 7.5, ait: 5 })

  const tariff = tariffOn(db.hs_tariffs, hs, today)
  const resolved = tariff ? resolveRates(tariff, db.at_rates, cls, today) : null
  const rates: DutyRates = override || !resolved ? manual : resolved
  const r = computeDuty({ fob, freight, insurance: ins === "" ? null : Number(ins), fx, rates })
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
          <div className="grid gap-3">
            <div className="grid gap-1.5">
              <Label className="text-xs">HS code</Label>
              <NativeSelect className="w-full" value={hs} onChange={(e) => setHs(e.target.value)}>
                {tariffs.map((t) => (
                  <NativeSelectOption key={t.id} value={t.hs_code}>
                    {t.hs_code} · {t.description}
                  </NativeSelectOption>
                ))}
              </NativeSelect>
              {tariff && (
                <p className="text-xs text-muted-foreground">
                  Effective {tariff.valid_from} → {tariff.valid_to}
                  {tariff.sro ? ` · ${tariff.sro}` : ""}
                  {tariff.permits.length ? ` · permits: ${tariff.permits.join(", ")}` : ""}
                </p>
              )}
            </div>
            <div className="grid gap-1.5">
              <Label className="text-xs">Importer class (drives AT)</Label>
              <NativeSelect className="w-full" value={cls} onChange={(e) => setCls(e.target.value as ImporterClass)}>
                {CLASSES.map((c) => (
                  <NativeSelectOption key={c} value={c}>{labelize(c)}</NativeSelectOption>
                ))}
              </NativeSelect>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <NumField label="FOB (USD)" value={fob} onChange={setFob} />
              <NumField label="Freight (USD)" value={freight} onChange={setFreight} />
              <div className="grid gap-1.5">
                <Label className="text-xs">Insurance (USD)</Label>
                <Input inputMode="decimal" value={ins} onChange={(e) => setIns(e.target.value.replace(/[^\d.]/g, ""))} placeholder="Blank = 1 % notional" />
              </div>
              <NumField label="Customs FX (BDT/USD)" value={fx} onChange={setFx} step="0.01" />
            </div>
            <label className="flex items-center gap-2 pt-1 text-sm">
              <Switch checked={override} onCheckedChange={setOverride} /> Override rates (advance ruling / SRO)
            </label>
            <div className="grid grid-cols-6 gap-1.5">
              {LAYERS.map((k) => (
                <div key={k} className="grid gap-1">
                  <Label className="text-[11px] uppercase">{k}</Label>
                  <Input
                    className="h-8 px-1.5 text-right tabular"
                    inputMode="decimal"
                    disabled={!override}
                    value={override ? manual[k] : rates[k]}
                    onChange={(e) => setManual((m) => ({ ...m, [k]: Number(e.target.value) || 0 }))}
                    aria-label={`${k.toUpperCase()} rate %`}
                  />
                </div>
              ))}
            </div>
            {resolved && !override && <p className="text-xs text-muted-foreground">AT from {resolved.at_source}</p>}
          </div>
        </Section>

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
            <DutyTable r={r} rates={rates} />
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

function NumField({ label, value, onChange, step }: { label: string; value: number; onChange: (n: number) => void; step?: string }) {
  return (
    <div className="grid gap-1.5">
      <Label className="text-xs">{label}</Label>
      <Input type="number" min={0} step={step} value={value} onChange={(e) => onChange(Number(e.target.value))} className="tabular" />
    </div>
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
