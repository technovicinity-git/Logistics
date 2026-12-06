"use client"

import Link from "next/link"
import { ClipboardCheckIcon, SmartphoneIcon } from "lucide-react"
import { useDB } from "@/lib/store"
import { Button } from "@/components/ui/button"
import { useIndex } from "@/lib/lookups"
import { fmtDateTime, num, labelize } from "@/lib/format"
import type { Job } from "@/lib/types"
import { Section, KV, Mono, StatusBadge, Money, EmptyState } from "../ui"
import { PlanTripForm } from "./plan-trip"
import { PlanRow } from "@/app/(erp)/transport/trips/trips-view"

export function JobTransport({ job }: { job: Job }) {
  const db = useDB()
  const ix = useIndex()
  const trips = db.trips.filter((t) => t.job_ids.includes(job.id))
  const pods = db.pods.filter((p) => p.job_id === job.id)
  const returns = db.empty_returns.filter((e) => e.job_id === job.id)
  const busy = new Set(db.trips.filter((t) => t.status !== "CANCELLED").flatMap((t) => t.container_nos))
  const freeContainers = db.containers.filter((c) => c.job_id === job.id && !busy.has(c.container_no)).length
  const canPlan = (job.stage === "RELEASED" || job.stage === "IN_DELIVERY") && (freeContainers > 0 || !trips.length)
  if (!trips.length && !canPlan) return <EmptyState title="No trips planned">Transport is planned after customs release (Step 17).</EmptyState>
  return (
    <div className="space-y-4">
      {canPlan && <PlanTripForm key={trips.length} job={job} />}
      {trips.map((t) => {
        const v = ix.vehicle.get(t.vehicle_id ?? "")
        const drv = ix.employee.get(t.driver_id ?? "")
        const pod = pods.find((p) => p.trip_id === t.id)
        const exp = db.trip_expenses.filter((e) => e.trip_id === t.id)
        return (
          <Section key={t.id} title={<span className="flex items-center gap-2"><Mono>{t.trip_no}</Mono> <span className="text-sm font-normal text-muted-foreground">{t.from} → {t.to}</span></span>} action={<StatusBadge value={t.status} />}>
            {t.status === "PLANNED" && (
              <div className="mb-4 rounded-lg border border-dashed p-3">
                <p className="text-sm font-medium">Dispatch · assign a vehicle and a driver</p>
                <PlanRow trip={t} />
              </div>
            )}
            {(t.status === "DISPATCHED" || t.status === "IN_TRANSIT") && !pod && (
              <div className="mb-4 flex flex-wrap items-center gap-2 rounded-lg border border-dashed p-3 text-sm">
                <span className="mr-auto text-muted-foreground">
                  {t.status === "DISPATCHED" ? "Next: the driver starts the trip in the Field app." : "On the road. At the consignee, capture the e-POD (name, NID, photos, signature)."}
                </span>
                {t.status === "DISPATCHED" && <Button size="sm" variant="outline" nativeButton={false} render={<Link href="/field" />}><SmartphoneIcon /> Open driver trips · Start trip</Button>}
                <Button size="sm" nativeButton={false} render={<Link href={`/field/pod?trip=${t.id}`} />}><ClipboardCheckIcon /> Capture e-POD</Button>
              </div>
            )}
            <KV
              cols={4}
              items={[
                ["Vehicle", v ? `${v.reg_no} · ${v.type}` : "—"],
                ["Driver", drv?.name ?? "—"],
                ["Load", `${labelize(t.load_type)} · ${num(t.packages)} pkgs · ${num(t.gross_kg)} kg`],
                ["Containers", t.container_nos.join(", ") || "—"],
                ["Scheduled", `${fmtDateTime(t.scheduled_start)} → ${fmtDateTime(t.scheduled_end)}`],
                ["Agreed ETA", fmtDateTime(t.agreed_eta)],
                ["Challan / gate pass", `${t.challan_no ?? "—"} / ${t.gate_pass_no ?? "—"}`],
                ["Seal", t.seal_no ?? "—"],
                ["Driver advance", <span key="a"><Money value={t.driver_advance_bdt} /> {t.advance_settled ? "· settled" : "· open"}</span>],
                ["Expenses", <Money key="e" value={exp.reduce((s, e) => s + e.amount_bdt, 0)} />],
                ["Delivered", fmtDateTime(t.delivered_at)],
                ["Route", t.route],
              ]}
            />
            {t.alerts.length > 0 && (
              <ul className="mt-3 space-y-1 border-t pt-2 text-xs">
                {t.alerts.map((a, i) => (
                  <li key={i} className="text-amber-800">⚠ {fmtDateTime(a.at)} · {a.text}</li>
                ))}
              </ul>
            )}
            {t.checkins.length > 0 && (
              <div className="mt-3 border-t pt-2 text-xs text-muted-foreground">
                GPS check-ins: {t.checkins.map((c) => `${c.location} (${fmtDateTime(c.at)})`).join(" → ")}
              </div>
            )}
            {pod && (
              <div className="mt-3 rounded-md border bg-muted/40 p-2.5 text-sm">
                <div className="flex items-center gap-2 font-medium">
                  e-POD <StatusBadge value={pod.condition} /> {pod.on_time ? <StatusBadge value="OK" label="On time" /> : <StatusBadge value="LATE" tone="red" label="Late" />}
                </div>
                <div className="mt-1 text-xs text-muted-foreground">
                  {pod.recipient_name ?? "—"} ({pod.recipient_id}) · signed {pod.signed ? "yes" : "no"} · {pod.photo_count} photos · {fmtDateTime(pod.arrival_at)} at {pod.lat.toFixed(4)}, {pod.lng.toFixed(4)}
                  {pod.captured_offline && " · captured offline"}
                  {pod.remarks && ` · “${pod.remarks}”`}
                </div>
              </div>
            )}
          </Section>
        )
      })}
      {returns.length > 0 && (
        <Section title="Empty returns & deposits" description="Step 22">
          <ul className="divide-y text-sm">
            {returns.map((e) => (
              <li key={e.id} className="flex flex-wrap items-center gap-3 py-2">
                <Mono>{e.container_no}</Mono>
                <span className="text-xs text-muted-foreground">{e.depot ?? "Depot TBD"} · EIR {e.eir_no ?? "—"} · {fmtDateTime(e.returned_at)}</span>
                <span className="ml-auto flex items-center gap-2">
                  <Money value={e.deposit_bdt} />
                  <StatusBadge value={e.deposit_status} />
                </span>
              </li>
            ))}
          </ul>
        </Section>
      )}
    </div>
  )
}
