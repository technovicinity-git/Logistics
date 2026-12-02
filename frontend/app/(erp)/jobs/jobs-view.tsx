"use client"

import { useMemo } from "react"
import { FlagIcon, LockIcon } from "lucide-react"
import { useDB } from "@/lib/store"
import { useIndex, useScopedJobs, placeName } from "@/lib/lookups"
import { STAGE_PHASE } from "@/lib/kpi"
import { reference } from "@/lib/seed"
import { fmtDate, labelize, MODE_LABEL } from "@/lib/format"
import type { Job } from "@/lib/types"
import { Guard } from "@/components/erp/session"
import { PageHeader, StatusBadge, Mono, Stat, Bar } from "@/components/erp/ui"
import { DataTable, opts, type Column } from "@/components/erp/data-table"

export function JobsView() {
  return (
    <Guard cap="jobs.job.view" module="M2">
      <Jobs />
    </Guard>
  )
}

const PHASE_NAME = new Map(reference.process.phases.map((p) => [p.phase, p.name]))

function Jobs() {
  const db = useDB()
  const ix = useIndex()
  const jobs = useScopedJobs()
  const docCount = useMemo(() => {
    const m = new Map<string, { got: number; all: number }>()
    for (const d of db.job_documents) {
      const x = m.get(d.job_id) ?? { got: 0, all: 0 }
      x.all++
      if (d.status !== "MISSING") x.got++
      m.set(d.job_id, x)
    }
    return m
  }, [db.job_documents])
  const active = jobs.filter((j) => j.status === "ACTIVE")

  const columns: Column<Job>[] = [
    {
      key: "no",
      header: "Job",
      cell: (r) => (
        <span className="flex items-center gap-1.5">
          <Mono className="font-medium text-primary">{r.job_no}</Mono>
          {r.discrepancy_open && <FlagIcon className="size-3.5 text-red-600" aria-label="Discrepancy open" />}
          {r.legal_hold && <LockIcon className="size-3.5 text-amber-600" aria-label="Legal hold" />}
        </span>
      ),
      value: (r) => r.job_no,
    },
    { key: "cust", header: "Customer", cell: (r) => <span className="line-clamp-1 max-w-48 font-medium">{ix.party.get(r.customer_id)?.name}</span>, value: (r) => ix.party.get(r.customer_id)?.name },
    { key: "svc", header: "Service", cell: (r) => <span className="whitespace-nowrap">{r.direction === "IMPORT" ? "Imp" : "Exp"} · {MODE_LABEL[r.mode]}</span>, value: (r) => `${r.direction} ${r.mode}` },
    { key: "com", header: "Commodity", cell: (r) => <span className="line-clamp-1 max-w-56 text-xs">{r.commodity}</span>, value: (r) => r.commodity },
    { key: "stage", header: "Stage", cell: (r) => <StatusBadge value={r.stage} />, value: (r) => r.step },
    {
      key: "prog",
      header: "Progress",
      cell: (r) => (
        <div className="flex w-28 items-center gap-2" title={`Step ${r.step} of 35 · ${PHASE_NAME.get(STAGE_PHASE[r.stage])}`}>
          <Bar value={r.step} max={35} tone={r.status === "CLOSED" ? "green" : "blue"} />
          <span className="w-7 text-right text-[11px] text-muted-foreground tabular">{r.step}</span>
        </div>
      ),
      value: (r) => r.step,
    },
    { key: "docs", header: "Docs", align: "right", cell: (r) => { const d = docCount.get(r.id); return d ? <span className={d.got < d.all ? "text-amber-700 tabular" : "tabular"}>{d.got}/{d.all}</span> : "—" }, value: (r) => docCount.get(r.id)?.got },
    { key: "eta", header: "ETA / ETD", cell: (r) => <span className="whitespace-nowrap text-xs">{fmtDate(r.direction === "IMPORT" ? r.eta : r.etd)}</span>, value: (r) => (r.direction === "IMPORT" ? r.eta : r.etd) },
  ]

  return (
    <>
      <PageHeader
        eyebrow="M2 · Jobs"
        steps="Steps 4–6"
        title="Job files"
        description="One job per won quotation, numbered by branch and direction. Each job carries its document checklist, permits, cost baseline and a full audit trail. You only see jobs in your branch or party scope."
      />
      <div className="mb-4 grid grid-cols-2 gap-3 md:grid-cols-5">
        <Stat label="Active jobs" value={active.length} />
        <Stat label="In customs" value={active.filter((j) => STAGE_PHASE[j.stage] === 4).length} />
        <Stat label="Discrepancy open" value={active.filter((j) => j.discrepancy_open).length} tone="critical" href="/jobs/documents" />
        <Stat label="Awaiting billing" value={active.filter((j) => j.stage === "DELIVERED" || j.stage === "SHIPPED").length} tone="warning" />
        <Stat label="Closed" value={jobs.filter((j) => j.status === "CLOSED").length} tone="good" />
      </div>
      <DataTable
        rows={jobs}
        columns={columns}
        rowKey={(r) => r.id}
        rowHref={(r) => `/jobs/${r.id}`}
        search={(r) => `${r.job_no} ${ix.party.get(r.customer_id)?.name} ${r.commodity} ${placeName(ix, r.origin)} ${placeName(ix, r.destination)} ${ix.user.get(r.assigned.ops)?.name} ${r.hs_code} ${r.transport_doc_no ?? ""} ${r.work_order_no ?? ""}`}
        filters={[
          { key: "phase", label: "Phase", options: opts(jobs.map((j) => String(STAGE_PHASE[j.stage])), (v) => `P${v} ${PHASE_NAME.get(Number(v))}`), get: (r) => String(STAGE_PHASE[r.stage]) },
          { key: "dir", label: "Direction", options: opts(jobs.map((j) => j.direction), labelize), get: (r) => r.direction },
          { key: "mode", label: "Mode", options: opts(jobs.map((j) => j.mode), (v) => MODE_LABEL[v]), get: (r) => r.mode },
          { key: "branch", label: "Branch", options: opts(jobs.map((j) => j.branch_id), (v) => ix.branch.get(v)?.code ?? v), get: (r) => r.branch_id },
          { key: "status", label: "Status", options: opts(jobs.map((j) => j.status), labelize), get: (r) => r.status },
        ]}
        exportName="jobs"
        pageSize={25}
      />
    </>
  )
}
