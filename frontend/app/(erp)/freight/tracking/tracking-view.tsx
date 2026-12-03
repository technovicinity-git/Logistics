"use client"

import { useMemo, useState } from "react"
import { useDB } from "@/lib/store"
import { useIndex, useScopedJobs, placeName } from "@/lib/lookups"
import { fmtDateTime, relative, MODE_LABEL } from "@/lib/format"
import { cn } from "@/lib/utils"
import { Guard } from "@/components/erp/session"
import { PageHeader, StatusBadge, Mono, Section, EmptyState, RowLink } from "@/components/erp/ui"
import { TrackingTimeline } from "@/components/erp/job/freight"
import { MilestoneForm } from "@/components/erp/job/freight-steps"
import { Input } from "@/components/ui/input"

export function TrackingView() {
  return (
    <Guard cap="freight.view" module="M3">
      <Tracking />
    </Guard>
  )
}

function Tracking() {
  const db = useDB()
  const ix = useIndex()
  const jobs = useScopedJobs()
  const [q, setQ] = useState("")
  const list = useMemo(() => {
    const byJob = new Map<string, typeof db.tracking_events>()
    for (const e of db.tracking_events) byJob.set(e.job_id, [...(byJob.get(e.job_id) ?? []), e])
    const booked = new Set(db.bookings.map((b) => b.job_id))
    return jobs
      .filter((j) => byJob.has(j.id) || booked.has(j.id))
      .map((j) => {
        const ev = [...(byJob.get(j.id) ?? [])].sort((a, b) => b.event_time.localeCompare(a.event_time))
        return { j, ev, last: ev[0] as (typeof ev)[number] | undefined }
      })
      .sort((a, b) => (b.last?.event_time ?? "9999").localeCompare(a.last?.event_time ?? "9999"))
  }, [db.tracking_events, db.bookings, jobs])
  const filtered = list.filter(({ j }) => !q || `${j.job_no} ${j.transport_doc_no} ${ix.party.get(j.customer_id)?.name} ${db.containers.filter((c) => c.job_id === j.id).map((c) => c.container_no).join(" ")}`.toLowerCase().includes(q.toLowerCase()))
  const [sel, setSel] = useState<string | null>(null)
  const current = filtered.find((x) => x.j.id === sel) ?? filtered[0]

  return (
    <>
      <PageHeader
        eyebrow="M3 · Freight"
        steps="Step 9"
        title="Shipment tracking"
        description="Milestones from carrier feeds (DCSA Track & Trace for ocean, IATA Cargo-XML for air) and manual updates, with ETA changes pushed to the customer portal (FR-FRT-005)."
      />
      <div className="grid gap-4 lg:grid-cols-[minmax(0,380px)_1fr]">
        <div className="space-y-2">
          <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Job, B/L, AWB, container…" aria-label="Filter shipments" />
          <ul className="max-h-[70vh] space-y-1.5 overflow-y-auto pr-1">
            {filtered.map(({ j, last }) => (
              <li key={j.id}>
                <button
                  type="button"
                  onClick={() => setSel(j.id)}
                  className={cn("w-full rounded-lg border bg-card p-2.5 text-left text-sm transition-colors hover:bg-muted/50", current?.j.id === j.id && "border-primary ring-1 ring-primary")}
                >
                  <div className="flex items-center gap-2">
                    <Mono className="font-medium">{j.job_no}</Mono>
                    <span className="ml-auto"><StatusBadge value={j.stage} /></span>
                  </div>
                  <div className="mt-0.5 truncate text-xs text-muted-foreground">{ix.party.get(j.customer_id)?.name} · {MODE_LABEL[j.mode]} · {placeName(ix, j.origin)} → {placeName(ix, j.destination)}</div>
                  <div className="mt-1 text-xs">
                    {last ? (
                      <>
                        {last.description} · {placeName(ix, last.location)} <span className="text-muted-foreground">{relative(last.event_time)}</span>
                      </>
                    ) : (
                      <span className="text-muted-foreground">Booked · no milestones yet</span>
                    )}
                  </div>
                </button>
              </li>
            ))}
          </ul>
        </div>
        {current ? (
          <Section
            title={<span className="flex items-center gap-2"><RowLink href={`/jobs/${current.j.id}?tab=freight`}>{current.j.job_no}</RowLink></span>}
            description={`${current.j.transport_doc_type === "AWB" ? "AWB" : "B/L"} ${current.j.transport_doc_no ?? "—"} · ETA ${fmtDateTime(current.j.eta)}`}
          >
            <div className="space-y-4">
              {current.j.status === "ACTIVE" && <MilestoneForm key={current.j.id} job={current.j} />}
              <TrackingTimeline events={current.ev} />
            </div>
          </Section>
        ) : (
          <EmptyState title="No shipments match" />
        )}
      </div>
    </>
  )
}
