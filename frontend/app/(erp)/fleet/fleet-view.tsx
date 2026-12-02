"use client"

import { Suspense, useMemo, useState } from "react"
import { useSearchParams } from "next/navigation"
import { FuelIcon, WrenchIcon, RotateCwIcon } from "lucide-react"
import { useDB, nowISO } from "@/lib/store"
import { useIndex } from "@/lib/lookups"
import { VEHICLE_DOCS, vehicleBlocks } from "@/lib/transport"
import { fuelBaseline, logFuel, logMaintenance, renewVehicleDoc, vehicleDocsDue } from "@/lib/mgmt"
import { fmtDate, labelize, num } from "@/lib/format"
import type { Vehicle } from "@/lib/types"
import { Guard, useSession } from "@/components/erp/session"
import { PageHeader, Section, StatusBadge, Mono, Stat, Money, Bar, KV } from "@/components/erp/ui"
import { DataTable, opts, type Column } from "@/components/erp/data-table"
import { useRun } from "@/components/erp/actions"
import { Fld } from "@/components/erp/form"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"

export function FleetView() {
  return (
    <Guard cap="fleet.view" module="M8">
      <Suspense>
        <Fleet />
      </Suspense>
    </Guard>
  )
}

const TIER_TONE = { EXPIRED: "red", D7: "red", D15: "amber", D30: "amber" } as const
const TIER_LABEL = { EXPIRED: "Expired", D7: "≤ 7 days", D15: "≤ 15 days", D30: "≤ 30 days" } as const

function Fleet() {
  const db = useDB()
  const ix = useIndex()
  const sel = useSearchParams().get("v")
  const today = nowISO().slice(0, 10)
  const rows = db.vehicles
  const due = useMemo(() => rows.flatMap((v) => vehicleDocsDue(v, today).filter((d) => d.tier).map((d) => ({ v, ...d }))).sort((a, b) => a.days - b.days), [rows, today])
  const spend = db.maintenance_logs.reduce((s, m) => s + m.cost_bdt, 0)
  const current = rows.find((v) => v.id === sel) ?? rows.find((v) => v.fuel_anomaly || vehicleBlocks(v, today).length) ?? null
  const columns: Column<Vehicle>[] = [
    { key: "reg", header: "Registration", cell: (r) => <><Mono className="font-medium">{r.reg_no}</Mono><span className="block text-[11px] text-muted-foreground">{labelize(r.type)} · {r.capacity_ton} t · {r.ownership === "OWNED" ? "owned" : `hired from ${ix.party.get(r.vendor_id ?? "")?.name}`}</span></>, value: (r) => r.reg_no },
    { key: "own", header: "Ownership", cell: () => null, value: (r) => r.ownership, className: "hidden" },
    { key: "bin", header: "Linked BIN", cell: (r) => (r.linked_bin ? <Mono className="text-xs">{r.linked_bin}</Mono> : <span className="text-xs font-medium text-red-700">Missing</span>), value: (r) => r.linked_bin },
    {
      key: "docs",
      header: "Documents",
      cell: (r) => {
        const d = vehicleDocsDue(r, today).filter((x) => x.tier)
        return d.length ? <span className="flex flex-wrap gap-1">{d.map((x) => <StatusBadge key={x.key} value={x.tier!} tone={TIER_TONE[x.tier!]} label={`${x.label} ${x.days < 0 ? "expired" : `${x.days} d`}`} />)}</span> : <span className="text-xs text-emerald-700">All valid</span>
      },
      value: (r) => vehicleDocsDue(r, today).filter((x) => x.tier).length,
    },
    {
      key: "svc",
      header: "Next service",
      cell: (r) => {
        const left = r.next_service_km - r.odometer_km
        const span = r.next_service_km - r.last_service_km
        return <div className="w-24 space-y-1"><Bar value={span - left} max={span} tone={left <= 0 ? "red" : left < 1000 ? "amber" : "blue"} /><span className={`text-xs ${left <= 0 ? "font-medium text-red-700" : "text-muted-foreground"}`}>{left <= 0 ? `${num(-left)} km overdue` : `in ${num(left)} km`}</span></div>
      },
      value: (r) => r.next_service_km - r.odometer_km,
    },
    { key: "fuel", header: "km/L", align: "right", cell: (r) => (r.fuel_kmpl ? <span className={r.fuel_anomaly ? "font-medium text-red-700" : ""}>{r.fuel_kmpl.toFixed(2)}{r.fuel_anomaly ? " ⚠" : ""}</span> : "—"), value: (r) => r.fuel_kmpl },
    { key: "status", header: "Status", cell: (r) => { const b = vehicleBlocks(r, today); return <StatusBadge value={b.length ? "BLOCKED" : r.status} tone={b.length ? "red" : undefined} /> }, value: (r) => r.status },
  ]

  return (
    <>
      <PageHeader
        eyebrow="M8 · Management"
        steps="Step 32"
        title="Fleet register"
        description="Owned and hired trucks, covered vans, reefers and prime movers: BRTA registration with linked BIN, fitness, tax token, route permit and insurance alerts at 30/15/7 days, preventive maintenance by kilometre, parts spend and fuel-efficiency anomalies. Any expired document blocks dispatch (FR-MIS-002)."
      />
      <div className="mb-4 grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat label="Vehicles" value={rows.length} hint={`${rows.filter((v) => v.ownership === "OWNED").length} owned`} />
        <Stat label="Documents due ≤ 30 days" value={due.length} tone={due.some((d) => d.tier === "EXPIRED" || d.tier === "D7") ? "critical" : due.length ? "warning" : "default"} />
        <Stat label="Fuel anomalies" value={rows.filter((v) => v.fuel_anomaly).length} tone={rows.some((v) => v.fuel_anomaly) ? "warning" : "default"} hint="> 15 % below type median" />
        <Stat label="Maintenance spend (logged)" value={<Money value={spend} short />} />
      </div>
      {due.length > 0 && (
        <Section title="Renewal alerts" description="Sent to the Transport Manager at 30, 15 and 7 days" className="mb-4">
          <ul className="divide-y text-sm">
            {due.map((d) => (
              <li key={`${d.v.id}-${d.key}`} className="flex flex-wrap items-center gap-3 py-2">
                <StatusBadge value={d.tier!} tone={TIER_TONE[d.tier!]} label={TIER_LABEL[d.tier!]} />
                <Mono>{d.v.reg_no}</Mono>
                <span>{d.label}</span>
                <span className="text-xs text-muted-foreground">expires {fmtDate(d.expiry)}</span>
                <RenewInline v={d.v} field={d.key} />
              </li>
            ))}
          </ul>
        </Section>
      )}
      <div className="grid gap-4 xl:grid-cols-3">
        <div className="xl:col-span-2">
          <DataTable
            rows={rows}
            columns={columns}
            rowKey={(r) => r.id}
            search={(r) => `${r.reg_no} ${r.type} ${r.gps_device ?? ""}`}
            filters={[
              { key: "t", label: "Type", options: opts(rows.map((r) => r.type), labelize), get: (r) => r.type },
              { key: "o", label: "Ownership", options: opts(rows.map((r) => r.ownership), labelize), get: (r) => r.ownership },
            ]}
            exportName="fleet-register"
            rowHref={(r) => `/fleet?v=${r.id}`}
          />
        </div>
        {current ? <VehiclePanel key={current.id} v={current} /> : <Section title="Vehicle file"><p className="text-sm text-muted-foreground">Select a vehicle to see its maintenance and fuel history.</p></Section>}
      </div>
    </>
  )
}

function RenewInline({ v, field }: { v: Vehicle; field: (typeof VEHICLE_DOCS)[number][0] }) {
  const run = useRun()
  const { can } = useSession()
  const [d, setD] = useState("")
  if (!can("fleet.manage")) return null
  return (
    <span className="ml-auto flex items-center gap-1.5">
      <Input type="date" className="h-7 w-36 text-xs" value={d} onChange={(e) => setD(e.target.value)} aria-label="New expiry date" />
      <Button size="xs" variant="outline" disabled={!d} onClick={() => run((p) => renewVehicleDoc(v.id, field, d, p), "Renewal recorded")}><RotateCwIcon /> Renew</Button>
    </span>
  )
}

function VehiclePanel({ v }: { v: Vehicle }) {
  const db = useDB()
  const { can } = useSession()
  const [dlg, setDlg] = useState<"m" | "f" | null>(null)
  const maint = db.maintenance_logs.filter((m) => m.vehicle_id === v.id)
  const fuel = db.fuel_logs.filter((f) => f.vehicle_id === v.id).slice(0, 6)
  const base = fuelBaseline(db, v.type)
  return (
    <Section
      title={<Mono>{v.reg_no}</Mono>}
      description={`${labelize(v.type)} · GPS ${v.gps_device ?? "none"}`}
      action={can("fleet.manage") ? <span className="flex gap-1.5"><Button size="xs" variant="outline" onClick={() => setDlg("m")}><WrenchIcon /> Service</Button><Button size="xs" variant="outline" onClick={() => setDlg("f")}><FuelIcon /> Fuel</Button></span> : undefined}
    >
      <KV cols={2} items={[["Odometer", `${num(v.odometer_km)} km`], ["Next service", `${num(v.next_service_km)} km`], ["km/L (last)", v.fuel_kmpl?.toFixed(2) ?? "—"], ["Type median", base?.toFixed(2) ?? "—"], ...VEHICLE_DOCS.map(([k, l]) => [l, fmtDate(v[k])] as [string, string])]} />
      <h4 className="mt-4 mb-1 text-xs font-semibold text-muted-foreground uppercase">Maintenance</h4>
      {maint.length ? (
        <ul className="divide-y text-xs">
          {maint.map((m) => <li key={m.id} className="flex gap-2 py-1.5"><span className="w-20">{fmtDate(m.date)}</span><span>{labelize(m.type)} · {m.workshop}</span><span className="ml-auto"><Money value={m.cost_bdt} decimals={0} /></span></li>)}
        </ul>
      ) : <p className="text-xs text-muted-foreground">No entries.</p>}
      <h4 className="mt-4 mb-1 text-xs font-semibold text-muted-foreground uppercase">Recent fuel</h4>
      {fuel.length ? (
        <ul className="divide-y text-xs">
          {fuel.map((f) => <li key={f.id} className="flex gap-2 py-1.5"><span className="w-20">{fmtDate(f.date)}</span><span>{f.litres} L · {f.km_since_last} km</span><span className={`ml-auto ${base && f.kmpl < base * 0.85 ? "font-medium text-red-700" : ""}`}>{f.kmpl.toFixed(2)} km/L</span></li>)}
        </ul>
      ) : <p className="text-xs text-muted-foreground">No fills logged.</p>}
      <LogDialog v={v} kind={dlg} onClose={() => setDlg(null)} />
    </Section>
  )
}

function LogDialog({ v, kind, onClose }: { v: Vehicle; kind: "m" | "f" | null; onClose: () => void }) {
  const run = useRun()
  const [a, setA] = useState({ type: "PREVENTIVE", cost: "", workshop: "Fleet in-house bay", notes: "", litres: "", amount: "", km: "" })
  const set = (k: keyof typeof a, val: string) => setA((x) => ({ ...x, [k]: val }))
  const submit = async () => {
    const ok = await run((p) => {
      if (kind === "m") return logMaintenance(v.id, { type: a.type, cost: Number(a.cost), workshop: a.workshop, notes: a.notes }, p)
      const r = logFuel(v.id, Number(a.litres), Number(a.amount), Number(a.km), p)
      return r?.status === 202 ? null : r
    }, kind === "m" ? "Maintenance logged" : "Fuel fill logged")
    if (ok) onClose()
  }
  return (
    <Dialog open={!!kind} onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{kind === "m" ? "Log maintenance" : "Log fuel fill"} — {v.reg_no}</DialogTitle>
          <DialogDescription>{kind === "m" ? "Preventive service resets the next-service kilometre (+10,000 km)." : "km/L is compared with the fleet median for this vehicle type."}</DialogDescription>
        </DialogHeader>
        {kind === "m" ? (
          <div className="grid grid-cols-2 gap-3">
            <Fld label="Type"><NativeSelect className="w-full" value={a.type} onChange={(e) => set("type", e.target.value)}>{["PREVENTIVE", "BREAKDOWN", "TYRES", "PARTS"].map((t) => <NativeSelectOption key={t} value={t}>{labelize(t)}</NativeSelectOption>)}</NativeSelect></Fld>
            <Fld label="Cost (BDT)"><Input inputMode="numeric" value={a.cost} onChange={(e) => set("cost", e.target.value.replace(/\D/g, ""))} /></Fld>
            <Fld label="Workshop" className="col-span-2"><Input value={a.workshop} onChange={(e) => set("workshop", e.target.value)} /></Fld>
            <Fld label="Notes" className="col-span-2"><Input value={a.notes} onChange={(e) => set("notes", e.target.value)} /></Fld>
          </div>
        ) : (
          <div className="grid grid-cols-3 gap-3">
            <Fld label="Litres"><Input inputMode="decimal" value={a.litres} onChange={(e) => set("litres", e.target.value.replace(/[^\d.]/g, ""))} /></Fld>
            <Fld label="Amount (BDT)"><Input inputMode="numeric" value={a.amount} onChange={(e) => set("amount", e.target.value.replace(/\D/g, ""))} /></Fld>
            <Fld label="km since last fill"><Input inputMode="numeric" value={a.km} onChange={(e) => set("km", e.target.value.replace(/\D/g, ""))} /></Fld>
          </div>
        )}
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>Cancel</Button>
          <Button onClick={submit}>Save</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
