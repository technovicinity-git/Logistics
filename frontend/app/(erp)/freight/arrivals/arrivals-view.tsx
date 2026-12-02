"use client"

import { useMemo } from "react"
import { useDB } from "@/lib/store"
import { useIndex, useScopedJobIds } from "@/lib/lookups"
import { confirmFundsReceived, requestPrearrivalFunds } from "@/lib/freight"
import { fmtDateTime, num, labelize } from "@/lib/format"
import type { ArrivalNotice } from "@/lib/types"
import { Guard, Can } from "@/components/erp/session"
import { PageHeader, StatusBadge, Mono, Stat, Money, Callout } from "@/components/erp/ui"
import { DataTable, opts, type Column } from "@/components/erp/data-table"
import { useRun } from "@/components/erp/actions"
import { Button } from "@/components/ui/button"

export function ArrivalsView() {
  return (
    <Guard cap="freight.view" module="M3">
      <Arrivals />
    </Guard>
  )
}

function Arrivals() {
  const db = useDB()
  const ix = useIndex()
  const ids = useScopedJobIds()
  const run = useRun()
  const rows = useMemo(() => db.arrival_notices.filter((a) => ids.has(a.job_id)), [db.arrival_notices, ids])
  const mismatch = rows.filter((a) => a.igm_amendment_needed || a.consignee_bin_match === false)
  const stop = (e: React.MouseEvent) => e.stopPropagation()
  const columns: Column<ArrivalNotice>[] = [
    { key: "job", header: "Job", cell: (r) => <Mono className="text-primary">{ix.job.get(r.job_id)?.job_no}</Mono>, value: (r) => ix.job.get(r.job_id)?.job_no },
    { key: "cust", header: "Consignee", cell: (r) => <span className="line-clamp-1 max-w-44">{ix.party.get(ix.job.get(r.job_id)?.customer_id ?? "")?.name}</span>, value: (r) => ix.party.get(ix.job.get(r.job_id)?.customer_id ?? "")?.name },
    { key: "rcv", header: "Notice", cell: (r) => <span className="text-xs whitespace-nowrap">{fmtDateTime(r.received_at)}</span>, value: (r) => r.received_at },
    { key: "igm", header: "IGM / line", cell: (r) => (r.igm_no ? <Mono className="text-xs">{r.igm_no} / {r.igm_line}</Mono> : <span className="text-muted-foreground">Awaited</span>), value: (r) => r.igm_no },
    {
      key: "pk",
      header: "IGM vs B/L pkgs",
      align: "right",
      cell: (r) => (r.igm_packages == null ? "—" : <span className={r.igm_packages !== r.bl_packages ? "font-medium text-red-700 tabular" : "tabular"}>{num(r.igm_packages)} / {num(r.bl_packages)}</span>),
      value: (r) => r.igm_packages,
    },
    { key: "bin", header: "BIN match", cell: (r) => (r.consignee_bin_match == null ? "—" : <StatusBadge value={r.consignee_bin_match ? "OK" : "MISSING"} label={r.consignee_bin_match ? "Match" : "Mismatch"} />), value: (r) => String(r.consignee_bin_match) },
    { key: "amd", header: "IGM amendment", cell: (r) => (r.igm_amendment_needed ? <StatusBadge value="RED" label="Needed" /> : "—"), value: (r) => String(r.igm_amendment_needed) },
    { key: "fund", header: "Pre-arrival funds", align: "right", cell: (r) => <Money value={r.prearrival_fund.total_bdt} />, value: (r) => r.prearrival_fund.total_bdt },
    {
      key: "fs",
      header: "Funds",
      cell: (r) =>
        r.prearrival_fund.status === "NOT_REQUESTED" ? (
          <Can cap="freight.prearrival.request" fallback={<StatusBadge value="NOT_REQUESTED" />}>
            <Button size="sm" variant="outline" onClick={(e) => { stop(e); run((p) => requestPrearrivalFunds(r.id, p), "Fund requisition sent to customer") }}>Request</Button>
          </Can>
        ) : r.prearrival_fund.status === "REQUESTED" ? (
          <Can cap="finance.receipt.create" fallback={<StatusBadge value="REQUESTED" />}>
            <Button size="sm" variant="outline" onClick={(e) => { stop(e); run((p) => confirmFundsReceived(r.id, p), "Advance received; money receipt issued") }}>Mark received</Button>
          </Can>
        ) : (
          <StatusBadge value={r.prearrival_fund.status} />
        ),
      value: (r) => r.prearrival_fund.status,
    },
  ]
  return (
    <>
      <PageHeader
        eyebrow="M3 · Freight"
        steps="Step 10"
        title="Arrivals & pre-arrival funds"
        description="Arrival notices matched against the IGM manifest (packages, consignee BIN), the DO checklist, and the customer’s advance for duty, DO and terminal charges, requested before the vessel berths (FR-FRT-006/007)."
      />
      <div className="mb-4 grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat label="Arrivals" value={rows.length} />
        <Stat label="IGM / BIN issues" value={mismatch.length} tone={mismatch.length ? "critical" : "default"} />
        <Stat label="Funds not requested" value={rows.filter((a) => a.prearrival_fund.status === "NOT_REQUESTED").length} tone="warning" />
        <Stat label="Advances awaited" value={<Money value={rows.filter((a) => a.prearrival_fund.status === "REQUESTED").reduce((s, a) => s + a.prearrival_fund.total_bdt, 0)} short />} />
      </div>
      {mismatch.length > 0 && (
        <div className="mb-4">
          <Callout tone="critical" title={`${mismatch.length} arrival(s) need an IGM amendment before the GD can be lodged`}>
            Package count or consignee BIN on the manifest doesn’t match the B/L. Ask the shipping line to amend the IGM.
          </Callout>
        </div>
      )}
      <DataTable
        rows={rows}
        columns={columns}
        rowKey={(r) => r.id}
        rowHref={(r) => `/jobs/${r.job_id}?tab=freight`}
        search={(r) => `${ix.job.get(r.job_id)?.job_no} ${r.igm_no}`}
        filters={[{ key: "fund", label: "Funds", options: opts(rows.map((r) => r.prearrival_fund.status), labelize), get: (r) => r.prearrival_fund.status }]}
        exportName="arrivals"
      />
    </>
  )
}
