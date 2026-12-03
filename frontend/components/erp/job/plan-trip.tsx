"use client"

/* Step 17: plan the delivery trip for a released job (vehicle + driver come at dispatch). */
import { RouteIcon } from "lucide-react"
import { useDB, nowISO } from "@/lib/store"
import { useIndex, placeName } from "@/lib/lookups"
import { planTrip } from "@/lib/transport"
import type { Job } from "@/lib/types"
import { useRun } from "@/components/erp/actions"
import { Can } from "@/components/erp/session"
import { useZodForm, ZCheckGroup, ZForm, ZInput, ZSelect, ZSubmit } from "@/components/erp/rhf"
import { count, isoDateTime, money, text, z } from "@/lib/validation"
import { Section } from "../ui"

const toLocal = (ms: number) => {
  const d = new Date(ms)
  const p = (n: number) => String(n).padStart(2, "0")
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`
}

export function PlanTripForm({ job }: { job: Job }) {
  const db = useDB()
  const ix = useIndex()
  const run = useRun()
  const busy = new Set(db.trips.filter((t) => t.status !== "CANCELLED").flatMap((t) => t.container_nos))
  const free = db.containers.filter((c) => c.job_id === job.id && !busy.has(c.container_no))
  const consignee = ix.party.get(job.customer_id)
  const needsContainers = free.length > 0

  const schema = z
    .object({
      container_nos: z.array(z.string()),
      from: text("From", 2, 120),
      to: text("Delivery address", 5, 200),
      load_type: z.enum(["FTL", "PTL", "MULTI_DROP"]),
      scheduled_start: isoDateTime("Start"),
      scheduled_end: isoDateTime("End"),
      agreed_eta: isoDateTime("Agreed ETA"),
      packages: count("Packages", 1, 10_000_000),
      gross_kg: count("Gross weight (kg)", 1, 1_000_000),
      driver_advance_bdt: money("Driver advance").max(100_000, "Driver advance can be at most ৳1,00,000"),
    })
    .superRefine((v, ctx) => {
      const add = (path: string, message: string) => ctx.addIssue({ code: "custom", path: [path], message })
      if (needsContainers && v.container_nos.length === 0) add("container_nos", "Pick at least one container")
      if (v.scheduled_end && v.scheduled_start && v.scheduled_end <= v.scheduled_start) add("scheduled_end", "Must be after the start")
      if (v.agreed_eta && v.scheduled_start && v.agreed_eta < v.scheduled_start) add("agreed_eta", "Can’t be before the start")
      if (v.scheduled_start && new Date(v.scheduled_start).getTime() < new Date(nowISO()).getTime() - 3600e3) add("scheduled_start", "Start can’t be in the past")
    })

  const now = new Date(nowISO()).getTime()
  const start = Math.ceil(now / 3600e3) * 3600e3 + 2 * 3600e3
  const form = useZodForm(schema, {
    container_nos: free.map((c) => c.container_no),
    from: placeName(ix, job.port_code),
    to: consignee?.address ?? "",
    load_type: "FTL",
    scheduled_start: toLocal(start),
    scheduled_end: toLocal(start + 10 * 3600e3),
    agreed_eta: toLocal(start + 12 * 3600e3),
    packages: job.packages,
    gross_kg: Math.round(job.gross_weight_kg),
    driver_advance_bdt: 6000,
  })

  return (
    <Section title="Plan delivery trip" description="Step 17 · schedule the trip from the port to the consignee. Assign the vehicle and driver when you dispatch it.">
      <ZForm form={form} className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4" onSubmit={(v) => run((p) => planTrip(job.id, v, p), "Trip planned · now assign a vehicle and driver")}>
        {needsContainers && (
          <ZCheckGroup
            name="container_nos"
            label="Containers on this trip"
            className="sm:col-span-2 lg:col-span-4"
            options={free.map((c) => ({ value: c.container_no, label: <span className="font-mono text-xs">{c.container_no} · {c.type} · {c.gross_kg.toLocaleString("en-IN")} kg</span> }))}
          />
        )}
        <ZInput name="from" label="From" />
        <ZInput name="to" label="Deliver to" className="sm:col-span-1 lg:col-span-2" />
        <ZSelect name="load_type" label="Load" options={[{ value: "FTL", label: "Full truck (FTL)" }, { value: "PTL", label: "Part load (PTL)" }, { value: "MULTI_DROP", label: "Multi-drop" }]} />
        <ZInput name="scheduled_start" label="Start" type="datetime-local" />
        <ZInput name="scheduled_end" label="End" type="datetime-local" />
        <ZInput name="agreed_eta" label="Agreed ETA (customer)" type="datetime-local" hint="Used for the on-time KPI" />
        <ZInput name="driver_advance_bdt" label="Driver advance (৳)" type="number" min={0} inputClassName="tabular" />
        <ZInput name="packages" label="Packages" type="number" min={1} inputClassName="tabular" />
        <ZInput name="gross_kg" label="Gross weight (kg)" type="number" min={1} inputClassName="tabular" />
        <div className="flex items-end sm:col-span-2">
          <Can cap="transport.trip.manage">
            <ZSubmit size="sm"><RouteIcon /> Plan trip</ZSubmit>
          </Can>
        </div>
      </ZForm>
    </Section>
  )
}
