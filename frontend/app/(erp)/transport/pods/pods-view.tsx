"use client"

import Link from "next/link"
import { useMemo } from "react"
import { useDB } from "@/lib/store"
import { useIndex, useScopedJobIds } from "@/lib/lookups"
import { fmtDateTime, labelize } from "@/lib/format"
import type { Pod } from "@/lib/types"
import { Guard } from "@/components/erp/session"
import { PageHeader, StatusBadge, Mono, Stat, Section, Callout } from "@/components/erp/ui"
import { DataTable, opts, type Column } from "@/components/erp/data-table"
import { Button } from "@/components/ui/button"

export function PodsView() {
  return (
    <Guard cap={["transport.view", "transport.pod.view"]}>
      <Pods />
    </Guard>
  )
}

function Pods() {
  const db = useDB()
  const ix = useIndex()
  const ids = useScopedJobIds()
  const rows = useMemo(() => db.pods.filter((p) => ids.has(p.job_id)), [db.pods, ids])
  const awaiting = db.trips.filter((t) => t.job_ids.some((j) => ids.has(j)) && (t.status === "DISPATCHED" || t.status === "IN_TRANSIT"))
  const exceptions = rows.filter((p) => p.condition !== "GOOD")
  const otd = rows.length ? Math.round((rows.filter((p) => p.on_time).length / rows.length) * 100) : 0
  const columns: Column<Pod>[] = [
    { key: "trip", header: "Trip", cell: (r) => <Mono>{ix.trip.get(r.trip_id)?.trip_no}</Mono>, value: (r) => ix.trip.get(r.trip_id)?.trip_no },
    { key: "job", header: "Job", cell: (r) => <Mono className="text-xs text-primary">{ix.job.get(r.job_id)?.job_no}</Mono>, value: (r) => ix.job.get(r.job_id)?.job_no },
    { key: "cons", header: "Consignee", cell: (r) => <span className="text-xs">{ix.party.get(ix.job.get(r.job_id)?.customer_id ?? "")?.name}</span>, value: (r) => ix.party.get(ix.job.get(r.job_id)?.customer_id ?? "")?.name },
    { key: "rec", header: "Received by", cell: (r) => <span className="text-xs">{r.recipient_name ?? "—"} <span className="text-muted-foreground">({r.recipient_id})</span></span>, value: (r) => r.recipient_name },
    { key: "at", header: "Arrived", cell: (r) => <span className="text-xs whitespace-nowrap">{fmtDateTime(r.arrival_at)}</span>, value: (r) => r.arrival_at },
    { key: "geo", header: "Geotag", cell: (r) => <Mono className="text-[11px] text-muted-foreground">{r.lat.toFixed(4)}, {r.lng.toFixed(4)}</Mono>, value: (r) => r.lat },
    { key: "ph", header: "Photos", align: "right", cell: (r) => r.photo_count, value: (r) => r.photo_count },
    { key: "sig", header: "Signed", cell: (r) => (r.signed ? "Yes" : <span className="text-red-700">No</span>), value: (r) => String(r.signed) },
    { key: "ot", header: "On time", cell: (r) => (r.on_time ? <StatusBadge value="OK" label="On time" /> : <StatusBadge value="LATE" tone="red" label="Late" />), value: (r) => String(r.on_time) },
    { key: "cond", header: "Condition", cell: (r) => <StatusBadge value={r.condition} />, value: (r) => r.condition },
    { key: "off", header: "Offline", cell: (r) => (r.captured_offline ? "Synced later" : "—"), value: (r) => String(r.captured_offline) },
  ]
  return (
    <>
      <PageHeader
        eyebrow="M5 · Transport"
        steps="Steps 20–21"
        title="Proof of delivery"
        description="e-PODs captured in the driver app: recipient name and ID, on-device signature, photos and a GPS geotag. PODs captured without signal queue on the device and sync with an idempotency key, so they’re never duplicated (FR-TRN-005/006)."
        actions={<Button variant="outline" nativeButton={false} render={<Link href="/field/pod" />}>Capture e-POD</Button>}
      />
      <div className="mb-4 grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat label="Awaiting POD" value={awaiting.length} />
        <Stat label="On-time delivery" value={`${otd}%`} hint={`${rows.length} PODs · target ≥ 95%`} tone={otd >= 95 ? "good" : "warning"} />
        <Stat label="Exceptions" value={exceptions.length} tone={exceptions.length ? "critical" : "default"} href="/finance/claims" />
        <Stat label="Captured offline" value={rows.filter((r) => r.captured_offline).length} />
      </div>
      {exceptions.length > 0 && (
        <div className="mb-4 space-y-2">
          {exceptions.map((p) => (
            <Callout key={p.id} tone="critical" title={`${labelize(p.condition)} on ${ix.job.get(p.job_id)?.job_no}`} action={<Button size="sm" variant="outline" nativeButton={false} render={<Link href="/finance/claims" />}>Claims</Button>}>
              {p.remarks ?? "No remarks"} · {p.photo_count} photos · {fmtDateTime(p.arrival_at)}
            </Callout>
          ))}
        </div>
      )}
      {awaiting.length > 0 && (
        <Section title="On the road, POD pending" className="mb-4">
          <ul className="divide-y text-sm">
            {awaiting.map((t) => (
              <li key={t.id} className="flex flex-wrap items-center gap-3 py-2">
                <Mono className="font-medium">{t.trip_no}</Mono>
                <span className="text-xs text-muted-foreground">{t.from} → {t.to} · ETA {fmtDateTime(t.agreed_eta)} · {ix.employee.get(t.driver_id ?? "")?.name}</span>
                <span className="ml-auto"><StatusBadge value={t.status} /></span>
              </li>
            ))}
          </ul>
        </Section>
      )}
      <DataTable
        rows={rows}
        columns={columns}
        rowKey={(r) => r.id}
        rowHref={(r) => `/jobs/${r.job_id}?tab=transport`}
        search={(r) => `${ix.trip.get(r.trip_id)?.trip_no} ${ix.job.get(r.job_id)?.job_no} ${r.recipient_name}`}
        filters={[{ key: "cond", label: "Condition", options: opts(rows.map((r) => r.condition), labelize), get: (r) => r.condition }]}
        exportName="pods"
      />
    </>
  )
}
