"use client"

import { useMemo } from "react"
import { useDB } from "@/lib/store"
import { useIndex, useScopedJobs } from "@/lib/lookups"
import { jobMargin } from "@/lib/kpi"
import { labelize, pct } from "@/lib/format"
import type { Job } from "@/lib/types"
import { Guard, useSession } from "@/components/erp/session"
import { PageHeader, StatusBadge, Mono, Stat, Money, Masked } from "@/components/erp/ui"
import { DataTable, opts, type Column } from "@/components/erp/data-table"

export function JobCostingView() {
  return (
    <Guard cap="finance.job_cost.view" module="M7">
      <Costing />
    </Guard>
  )
}

interface Row {
  job: Job
  est: number
  act: number
  overruns: number
  estPct: number
  actPct: number | null
}

function Costing() {
  const db = useDB()
  const ix = useIndex()
  const jobs = useScopedJobs()
  const { margin, can } = useSession()
  const seesEst = margin || can("finance.job_cost.view_estimate") || can("finance.job_cost.view")
  const rows: Row[] = useMemo(
    () =>
      jobs.map((job) => {
        const jc = db.job_costs.find((c) => c.job_id === job.id)
        const m = jobMargin(db, job)
        return {
          job,
          est: jc?.lines.reduce((s, l) => s + l.estimated_bdt, 0) ?? 0,
          act: jc?.lines.reduce((s, l) => s + l.actual_bdt, 0) ?? 0,
          overruns: jc?.lines.filter((l) => l.status === "OVERRUN_PENDING_APPROVAL").length ?? 0,
          estPct: m.estPct,
          actPct: m.actualPct,
        }
      }),
    [db, jobs],
  )
  const columns: Column<Row>[] = [
    { key: "job", header: "Job", cell: (r) => <Mono className="font-medium">{r.job.job_no}</Mono>, value: (r) => r.job.job_no },
    { key: "cust", header: "Customer", cell: (r) => ix.party.get(r.job.customer_id)?.name, value: (r) => ix.party.get(r.job.customer_id)?.name },
    { key: "stage", header: "Stage", cell: (r) => <StatusBadge value={r.job.stage} />, value: (r) => r.job.step },
    { key: "est", header: "Estimated cost", align: "right", cell: (r) => (seesEst ? <Money value={r.est} short /> : <Masked />), value: (r) => r.est, noExport: !seesEst },
    { key: "act", header: "Actual to date", align: "right", cell: (r) => (seesEst ? <Money value={r.act} short /> : <Masked />), value: (r) => r.act, noExport: !seesEst },
    {
      key: "burn",
      header: "Burn",
      align: "right",
      cell: (r) => (r.est ? <span className={r.act > r.est * 1.05 ? "font-medium text-red-700" : ""}>{pct((r.act / r.est) * 100, 0)}</span> : "—"),
      value: (r) => (r.est ? r.act / r.est : 0),
    },
    { key: "margin", header: "Margin est. → actual", align: "right", cell: (r) => (margin ? <span className="tabular">{pct(r.estPct)} → {pct(r.actPct)}</span> : <Masked />), value: (r) => (margin ? r.estPct : null), noExport: !margin },
    { key: "ovr", header: "Overruns", cell: (r) => (r.overruns ? <StatusBadge value="OVERRUN_PENDING_APPROVAL" label={`${r.overruns} pending`} /> : <span className="text-muted-foreground">—</span>), value: (r) => r.overruns },
  ]
  const active = rows.filter((r) => r.job.status !== "CLOSED")
  const pending = rows.reduce((s, r) => s + r.overruns, 0)

  return (
    <>
      <PageHeader
        eyebrow="M7 · Finance"
        steps="Step 26"
        title="Job costing"
        description="Live cost sheet per job: the frozen Phase 1 estimate against actuals accrued from vendor bills, duty challans and trip vouchers. Any line more than 5 % or ৳10,000 over estimate, or any unbudgeted demurrage, is held for approval (FR-FIN-001/002)."
      />
      <div className="mb-4 grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat label="Open jobs" value={active.length} />
        <Stat label="Estimated cost (open)" value={seesEst ? <Money value={active.reduce((s, r) => s + r.est, 0)} short /> : <Masked />} />
        <Stat label="Actual to date (open)" value={seesEst ? <Money value={active.reduce((s, r) => s + r.act, 0)} short /> : <Masked />} />
        <Stat label="Overrun lines pending" value={pending} tone={pending ? "warning" : "default"} href="/approvals" />
      </div>
      <DataTable
        rows={rows}
        columns={columns}
        rowKey={(r) => r.job.id}
        rowHref={(r) => `/finance/job-costing/${r.job.id}`}
        search={(r) => `${r.job.job_no} ${ix.party.get(r.job.customer_id)?.name}`}
        filters={[
          { key: "stage", label: "Stage", options: opts(rows.map((r) => r.job.stage), labelize), get: (r) => r.job.stage },
          { key: "ovr", label: "Overrun", options: [{ value: "yes", label: "Has pending overrun" }, { value: "no", label: "Within tolerance" }], get: (r) => (r.overruns ? "yes" : "no") },
        ]}
        exportName="job-costing"
      />
    </>
  )
}
