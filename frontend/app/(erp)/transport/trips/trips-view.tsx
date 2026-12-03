"use client"

import Link from "next/link"

import { useMemo } from "react"
import { SendIcon, TriangleAlertIcon, MapPinIcon } from "lucide-react"
import { useDB, nowISO } from "@/lib/store"
import { useIndex, useScopedJobIds } from "@/lib/lookups"
import { conflicts, dispatchTrip, driverBlocks, vehicleBlocks } from "@/lib/transport"
import { fmtDateTime, labelize, relative, num } from "@/lib/format"
import type { Trip } from "@/lib/types"
import { Guard, Can } from "@/components/erp/session"
import { PageHeader, StatusBadge, Mono, Stat, Section, Money } from "@/components/erp/ui"
import { DataTable, opts, type Column } from "@/components/erp/data-table"
import { useRun } from "@/components/erp/actions"
import { useZodForm, ZForm, ZSelect, ZSubmit } from "@/components/erp/rhf"
import { pick, z } from "@/lib/validation"

export function TripsView() {
  return (
    <Guard cap="transport.view" module="M5">
      <Trips />
    </Guard>
  )
}

function Trips() {
  const db = useDB()
  const ix = useIndex()
  const ids = useScopedJobIds()
  const rows = useMemo(() => db.trips.filter((t) => t.job_ids.some((j) => ids.has(j))), [db.trips, ids])
  const planned = rows.filter((t) => t.status === "PLANNED")
  const live = rows.filter((t) => t.status === "DISPATCHED" || t.status === "IN_TRANSIT")
  const today = nowISO().slice(0, 10)
  const blockedVehicles = db.vehicles.filter((v) => vehicleBlocks(v, today).length)

  const columns: Column<Trip>[] = [
    { key: "no", header: "Trip", cell: (r) => <Mono className="font-medium">{r.trip_no}</Mono>, value: (r) => r.trip_no },
    { key: "jobs", header: "Job(s)", cell: (r) => <span className="text-xs">{r.job_ids.map((j) => ix.job.get(j)?.job_no).join(", ")}</span>, value: (r) => r.job_ids.length },
    { key: "route", header: "Route", cell: (r) => <span className="whitespace-nowrap text-xs">{r.from} → {r.to}</span>, value: (r) => r.from },
    { key: "load", header: "Load", cell: (r) => <span className="text-xs">{labelize(r.load_type)} · {r.container_nos.length ? r.container_nos.join(", ") : `${num(r.packages)} pkgs`}</span>, value: (r) => r.load_type },
    { key: "veh", header: "Vehicle", cell: (r) => <span className="text-xs">{ix.vehicle.get(r.vehicle_id ?? "")?.reg_no ?? "—"}</span>, value: (r) => ix.vehicle.get(r.vehicle_id ?? "")?.reg_no },
    { key: "drv", header: "Driver", cell: (r) => <span className="text-xs">{ix.employee.get(r.driver_id ?? "")?.name ?? "—"}</span>, value: (r) => ix.employee.get(r.driver_id ?? "")?.name },
    { key: "start", header: "Start", cell: (r) => <span className="text-xs whitespace-nowrap">{fmtDateTime(r.scheduled_start)}</span>, value: (r) => r.scheduled_start },
    { key: "eta", header: "Agreed ETA", cell: (r) => <span className="text-xs whitespace-nowrap">{fmtDateTime(r.agreed_eta)}</span>, value: (r) => r.agreed_eta },
    { key: "adv", header: "Advance", align: "right", cell: (r) => <Money value={r.driver_advance_bdt} decimals={0} />, value: (r) => r.driver_advance_bdt },
    { key: "status", header: "Status", cell: (r) => <StatusBadge value={r.status} />, value: (r) => r.status },
  ]

  return (
    <>
      <PageHeader
        eyebrow="M5 · Transport"
        steps="Steps 17–18"
        title="Dispatch board"
        description="Assign vehicles and drivers to planned trips. Dispatch is blocked for vehicles with expired fitness, tax token, route permit or insurance, drivers with expired licences, and any vehicle or driver already booked in the same window (FR-TRN-001/002)."
      />
      <div className="mb-4 grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat label="To dispatch" value={planned.length} tone={planned.length ? "warning" : "default"} />
        <Stat label="On the road" value={live.length} />
        <Stat label="Exceptions" value={live.reduce((s, t) => s + t.alerts.length, 0)} tone="warning" />
        <Stat label="Vehicles blocked" value={blockedVehicles.length} tone={blockedVehicles.length ? "critical" : "default"} href="/fleet" />
      </div>

      {planned.length > 0 && (
        <Section title="Planned: assign & dispatch" className="mb-4">
          <div className="space-y-3">
            {planned.map((t) => (
              <PlanRow key={t.id} trip={t} />
            ))}
          </div>
        </Section>
      )}

      {live.length > 0 && (
        <Section title="On the road" description="GPS check-ins and exceptions (stoppage > 30 min, route deviation)" className="mb-4">
          <div className="grid gap-3 lg:grid-cols-2">
            {live.map((t) => {
              const last = t.checkins.at(-1)
              return (
                <div key={t.id} className="rounded-lg border p-3 text-sm">
                  <div className="flex items-center gap-2">
                    <Mono className="font-semibold">{t.trip_no}</Mono>
                    <span className="text-xs text-muted-foreground">{t.from} → {t.to}</span>
                    <span className="ml-auto"><StatusBadge value={t.status} /></span>
                  </div>
                  <div className="mt-1 text-xs text-muted-foreground">
                    {ix.vehicle.get(t.vehicle_id ?? "")?.reg_no} · {ix.employee.get(t.driver_id ?? "")?.name} · ETA {fmtDateTime(t.agreed_eta)}
                  </div>
                  {last && (
                    <div className="mt-2 flex items-center gap-1.5 text-xs">
                      <MapPinIcon className="size-3.5 text-primary" aria-hidden /> {last.location} · {relative(last.at)}
                    </div>
                  )}
                  {t.alerts.map((a, i) => (
                    <div key={i} className="mt-1.5 flex items-start gap-1.5 text-xs text-amber-800">
                      <TriangleAlertIcon className="mt-0.5 size-3.5 shrink-0" aria-hidden /> {a.text} <span className="text-muted-foreground">({relative(a.at)})</span>
                    </div>
                  ))}
                </div>
              )
            })}
          </div>
        </Section>
      )}

      <DataTable
        rows={rows}
        columns={columns}
        rowKey={(r) => r.id}
        rowHref={(r) => `/jobs/${r.job_ids[0]}?tab=transport`}
        search={(r) => `${r.trip_no} ${r.job_ids.map((j) => ix.job.get(j)?.job_no).join(" ")} ${r.container_nos.join(" ")} ${r.challan_no ?? ""}`}
        filters={[
          { key: "status", label: "Status", options: opts(rows.map((r) => r.status), labelize), get: (r) => r.status },
          { key: "load", label: "Load", options: opts(rows.map((r) => r.load_type), labelize), get: (r) => r.load_type },
        ]}
        exportName="trips"
      />
    </>
  )
}

export function PlanRow({ trip }: { trip: Trip }) {
  const db = useDB()
  const ix = useIndex()
  const run = useRun()
  const day = trip.scheduled_start.slice(0, 10)
  const drivers = db.employees.filter((e) => e.type === "DRIVER")
  const schema = z
    .object({ vehicleId: pick("Vehicle"), driverId: pick("Driver") })
    .superRefine((x, ctx) => {
      const vv = db.vehicles.find((y) => y.id === x.vehicleId)
      const dd = drivers.find((y) => y.id === x.driverId)
      const vBlock = vv ? vehicleBlocks(vv, day)[0] : null
      const dBlock = dd ? driverBlocks(dd, day)[0] : null
      if (vBlock) ctx.addIssue({ code: "custom", path: ["vehicleId"], message: `Vehicle can’t go: ${vBlock}` })
      if (dBlock) ctx.addIssue({ code: "custom", path: ["driverId"], message: `Driver can’t go: ${dBlock}` })
      if (conflicts(db, trip, x.vehicleId || null, x.driverId || null).length) ctx.addIssue({ code: "custom", path: ["vehicleId"], message: "Double-booked with another trip in this window" })
    })
  const form = useZodForm(schema, { vehicleId: trip.vehicle_id ?? "", driverId: trip.driver_id ?? "" })
  const [veh, drv] = form.watch(["vehicleId", "driverId"])
  const clash = conflicts(db, trip, veh || null, drv || null)
  const v = db.vehicles.find((x) => x.id === veh)
  const d = drivers.find((x) => x.id === drv)
  const vb = v ? vehicleBlocks(v, day) : []
  const dbk = d ? driverBlocks(d, day) : []
  return (
    <div className="rounded-lg border p-3">
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <Mono className="font-semibold">{trip.trip_no}</Mono>
        <span>{trip.from} → {trip.to}</span>
        <span className="text-xs text-muted-foreground">
          {trip.job_ids.map((j) => ix.job.get(j)?.job_no).join(", ")} · {labelize(trip.load_type)} · {num(trip.gross_kg)} kg · {fmtDateTime(trip.scheduled_start)} → {fmtDateTime(trip.scheduled_end)}
        </span>
      </div>
      <ZForm form={form} className="mt-3 flex flex-wrap items-start gap-2" onSubmit={(x) => run((p) => dispatchTrip(trip.id, x.vehicleId, x.driverId, p), `${trip.trip_no} dispatched`)}>
        <div className="min-w-72">
          <ZSelect
            name="vehicleId"
            placeholder="Choose vehicle…"
            options={db.vehicles.map((x) => {
              const b = vehicleBlocks(x, day)
              return { value: x.id, label: `${x.reg_no} · ${labelize(x.type)} · ${x.capacity_ton} t${x.ownership === "HIRED" ? " · hired" : ""}${b.length ? ` — ${b[0]}` : ""}` }
            })}
          />
        </div>
        <div className="min-w-60">
          <ZSelect
            name="driverId"
            placeholder="Choose driver…"
            options={drivers.map((x) => {
              const b = driverBlocks(x, day)
              return { value: x.id, label: `${x.name}${b.length ? ` — ${b[0]}` : ` · licence to ${x.licence_expiry}`}` }
            })}
          />
        </div>
        <Can cap="transport.trip.manage">
          <ZSubmit>
            <SendIcon /> Dispatch
          </ZSubmit>
        </Can>
      </ZForm>
      <p className="mt-1.5 text-xs text-muted-foreground">
        Not in the list? <Link className="text-primary underline-offset-2 hover:underline" href="/fleet?new=1">Add a vehicle</Link> · <Link className="text-primary underline-offset-2 hover:underline" href="/hr/drivers?new=1">Add a driver</Link>
      </p>
      {(vb.length > 0 || dbk.length > 0 || clash.length > 0) && (
        <ul className="mt-2 space-y-0.5 text-xs text-red-700">
          {vb.map((b) => <li key={b}>Vehicle: {b}</li>)}
          {dbk.map((b) => <li key={b}>Driver: {b}</li>)}
          {clash.map((c) => <li key={c.id}>Conflicts with {c.trip_no} ({fmtDateTime(c.scheduled_start)} → {fmtDateTime(c.scheduled_end)})</li>)}
        </ul>
      )}
    </div>
  )
}
