"use client"

import { useMemo } from "react"
import { useDB } from "@/lib/store"
import { useIndex, useScopedJobIds, placeName } from "@/lib/lookups"
import { confirmBooking } from "@/lib/freight"
import { fmtDateTime, hoursUntil, relative, labelize, MODE_LABEL } from "@/lib/format"
import type { Booking } from "@/lib/types"
import { Guard, Can } from "@/components/erp/session"
import { PageHeader, StatusBadge, Mono, Stat } from "@/components/erp/ui"
import { DataTable, opts, type Column } from "@/components/erp/data-table"
import { useRun } from "@/components/erp/actions"
import { Button } from "@/components/ui/button"

export function BookingsView() {
  return (
    <Guard cap="freight.view" module="M3">
      <Bookings />
    </Guard>
  )
}

/** The earliest cut-off still ahead (SI → VGM → gate-in). */
const nextCutoff = (b: Booking) => {
  if (!b.cutoffs || b.status === "SAILED" || b.status === "ARRIVED") return null
  const list = (["si", "vgm", "gate_in"] as const).map((k) => ({ k, at: b.cutoffs![k], h: hoursUntil(b.cutoffs![k]) ?? -1 })).filter((x) => x.h > -6)
  return list.sort((a, b) => a.h - b.h)[0] ?? null
}

function Bookings() {
  const db = useDB()
  const ix = useIndex()
  const ids = useScopedJobIds()
  const run = useRun()
  const rows = useMemo(() => db.bookings.filter((b) => ids.has(b.job_id)), [db.bookings, ids])
  const soon = rows.filter((b) => (nextCutoff(b)?.h ?? 99) <= 24).length
  const columns: Column<Booking>[] = [
    { key: "job", header: "Job", cell: (r) => <Mono className="text-primary">{ix.job.get(r.job_id)?.job_no}</Mono>, value: (r) => ix.job.get(r.job_id)?.job_no },
    { key: "mode", header: "Mode", cell: (r) => MODE_LABEL[ix.job.get(r.job_id)?.mode ?? ""] ?? "—", value: (r) => ix.job.get(r.job_id)?.mode },
    { key: "carrier", header: "Carrier", cell: (r) => <span className="line-clamp-1 max-w-40">{ix.party.get(r.carrier_id ?? "")?.name ?? "—"}</span>, value: (r) => ix.party.get(r.carrier_id ?? "")?.name },
    { key: "vsl", header: "Vessel / flight", cell: (r) => <span className="whitespace-nowrap text-xs">{r.flight_no ?? (r.vessel ? `${r.vessel} ${r.voyage}` : "—")}</span>, value: (r) => r.vessel ?? r.flight_no },
    { key: "lane", header: "POL → POD", cell: (r) => <span className="whitespace-nowrap text-xs">{placeName(ix, r.pol)} → {placeName(ix, r.pod)}</span>, value: (r) => r.pol },
    { key: "etd", header: "ETD", cell: (r) => <span className="text-xs whitespace-nowrap">{fmtDateTime(r.etd)}</span>, value: (r) => r.etd },
    { key: "eta", header: "ETA", cell: (r) => <span className="text-xs whitespace-nowrap">{fmtDateTime(r.eta)}</span>, value: (r) => r.eta },
    {
      key: "cut",
      header: "Next cut-off",
      cell: (r) => {
        const c = nextCutoff(r)
        if (!c) return <span className="text-muted-foreground">—</span>
        return <StatusBadge value={c.h <= 6 ? "T24" : c.h <= 24 ? "T48" : "UPCOMING"} label={`${c.k === "si" ? "SI" : c.k === "vgm" ? "VGM" : "Gate-in"} ${relative(c.at)}`} />
      },
      value: (r) => nextCutoff(r)?.h ?? 9999,
    },
    { key: "doc", header: "MBL / MAWB", cell: (r) => <Mono className="text-xs">{r.mbl_no ?? r.mawb_no ?? "—"}</Mono>, value: (r) => r.mbl_no ?? r.mawb_no },
    {
      key: "status",
      header: "Status",
      cell: (r) =>
        r.status === "REQUESTED" ? (
          <Can cap="freight.booking.manage" fallback={<StatusBadge value={r.status} />}>
            <Button size="sm" variant="outline" onClick={(e) => { e.stopPropagation(); run((p) => confirmBooking(r.id, p), "Booking confirmed") }}>Confirm</Button>
          </Can>
        ) : (
          <StatusBadge value={r.status} />
        ),
      value: (r) => r.status,
      noExport: false,
    },
  ]
  return (
    <>
      <PageHeader
        eyebrow="M3 · Freight"
        steps="Steps 7–9"
        title="Bookings & B/L"
        description="Carrier bookings with SI, VGM and gate-in cut-offs (alerts at T-24 h and T-6 h), and master/house transport documents (FR-FRT-001…004)."
      />
      <div className="mb-4 grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat label="Confirmed (not sailed)" value={rows.filter((b) => b.status === "CONFIRMED").length} />
        <Stat label="Cut-off ≤ 24 h" value={soon} tone={soon ? "warning" : "default"} />
        <Stat label="At sea / in air" value={rows.filter((b) => b.status === "SAILED").length} />
        <Stat label="Arrived" value={rows.filter((b) => b.status === "ARRIVED").length} tone="good" />
      </div>
      <DataTable
        rows={rows}
        columns={columns}
        rowKey={(r) => r.id}
        rowHref={(r) => `/jobs/${r.job_id}?tab=freight`}
        search={(r) => `${ix.job.get(r.job_id)?.job_no} ${r.booking_ref} ${r.vessel} ${r.flight_no} ${r.mbl_no} ${r.hbl_no} ${r.mawb_no} ${r.hawb_no}`}
        filters={[
          { key: "status", label: "Status", options: opts(rows.map((r) => r.status), labelize), get: (r) => r.status },
          { key: "carrier", label: "Carrier", options: opts(rows.map((r) => r.carrier_id ?? ""), (v) => ix.party.get(v)?.name ?? v), get: (r) => r.carrier_id },
        ]}
        exportName="bookings"
      />
    </>
  )
}
