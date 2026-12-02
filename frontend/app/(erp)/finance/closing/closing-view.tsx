"use client"

import Link from "next/link"
import { Suspense, useMemo } from "react"
import { useSearchParams } from "next/navigation"
import { CheckCircle2Icon, LockKeyholeIcon, SendIcon, XCircleIcon } from "lucide-react"
import { useDB } from "@/lib/store"
import { useIndex, useScopedJobs } from "@/lib/lookups"
import { closingChecks } from "@/lib/closing"
import { jobMargin } from "@/lib/kpi"
import { closeJob, requestClose } from "@/lib/workflow"
import { fmtDateTime, pct } from "@/lib/format"
import type { Job } from "@/lib/types"
import { Guard, useSession } from "@/components/erp/session"
import { PageHeader, Section, StatusBadge, Mono, Stat, Callout, Masked, RowLink } from "@/components/erp/ui"
import { DataTable, type Column } from "@/components/erp/data-table"
import { useRun } from "@/components/erp/actions"
import { Button } from "@/components/ui/button"

export function ClosingView() {
  return (
    <Guard cap={["finance.job.close", "finance.job.close_request", "finance.job_cost.view"]} module="M7">
      <Suspense>
        <Closing />
      </Suspense>
    </Guard>
  )
}

const FIX: Record<string, (j: Job) => string> = {
  a: (j) => (j.direction === "IMPORT" ? "/transport/pods" : `/jobs/${j.id}?tab=customs`),
  b: () => "/transport/empty-returns",
  c: () => "/finance/payables",
  d: () => "/finance/invoices",
  e: (j) => `/finance/job-costing/${j.id}`,
  f: (j) => `/jobs/${j.id}?tab=documents`,
}

interface Row {
  job: Job
  passed: number
  total: number
  requested: boolean
}

function Closing() {
  const db = useDB()
  const ix = useIndex()
  const jobs = useScopedJobs()
  const sel = useSearchParams().get("job")
  const rows: Row[] = useMemo(
    () =>
      jobs
        .filter((j) => ["DELIVERED", "SHIPPED", "BILLED", "CLOSED"].includes(j.stage))
        .map((job) => {
          const c = closingChecks(db, job).filter((x) => x.applies)
          return { job, passed: c.filter((x) => x.ok).length, total: c.length, requested: !!db.job_costs.find((x) => x.job_id === job.id)?.close_requested_by }
        })
        .sort((a, b) => Number(a.job.status === "CLOSED") - Number(b.job.status === "CLOSED") || b.passed / b.total - a.passed / a.total),
    [db, jobs],
  )
  const current = rows.find((r) => r.job.id === sel)?.job ?? rows.find((r) => r.job.status !== "CLOSED")?.job
  const columns: Column<Row>[] = [
    { key: "job", header: "Job", cell: (r) => <Mono className="font-medium">{r.job.job_no}</Mono>, value: (r) => r.job.job_no },
    { key: "cust", header: "Customer", cell: (r) => <span className="block max-w-48 truncate">{ix.party.get(r.job.customer_id)?.name}</span>, value: (r) => ix.party.get(r.job.customer_id)?.name },
    { key: "stage", header: "Stage", cell: (r) => <StatusBadge value={r.job.stage} />, value: (r) => r.job.stage },
    { key: "gate", header: "Pre-flight", cell: (r) => (r.job.status === "CLOSED" ? <span className="inline-flex items-center gap-1 text-xs text-muted-foreground"><LockKeyholeIcon className="size-3" /> Locked {fmtDateTime(r.job.closed_at).slice(0, 11)}</span> : <span className={r.passed === r.total ? "font-medium text-emerald-700" : ""}>{r.passed}/{r.total} passed</span>), value: (r) => r.passed / r.total },
    { key: "req", header: "Ops readiness", cell: (r) => (r.requested ? <StatusBadge value="SUBMITTED" tone="blue" /> : <span className="text-muted-foreground">—</span>), value: (r) => Number(r.requested) },
  ]
  const closedCount = rows.filter((r) => r.job.status === "CLOSED").length

  return (
    <>
      <PageHeader
        eyebrow="M7 · Finance"
        steps="Step 30"
        title="Job closing gate"
        description="A job is locked only when every pre-flight check passes: delivery evidenced, empties returned, advances and vendor accruals settled, Mushak invoice finalized, actual profit verified, and the dossier archived to WORM storage. Operations submits readiness; a different person, the Finance Controller, closes (FR-FIN-009, SOD-06)."
      />
      <div className="mb-4 grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat label="In closing pipeline" value={rows.length - closedCount} />
        <Stat label="All checks passing" value={rows.filter((r) => r.job.status !== "CLOSED" && r.passed === r.total).length} tone="good" />
        <Stat label="Readiness submitted" value={rows.filter((r) => r.job.status !== "CLOSED" && r.requested).length} />
        <Stat label="Closed & archived" value={closedCount} />
      </div>
      <div className="grid gap-4 xl:grid-cols-5">
        <div className="xl:col-span-3">
          <DataTable rows={rows} columns={columns} rowKey={(r) => r.job.id} rowHref={(r) => `/finance/closing?job=${r.job.id}`} search={(r) => `${r.job.job_no} ${ix.party.get(r.job.customer_id)?.name}`} exportName="closing-pipeline" />
        </div>
        <div className="xl:col-span-2">{current ? <Gate key={current.id} job={current} /> : <Section title="Pre-flight"><p className="text-sm text-muted-foreground">No jobs in the closing pipeline.</p></Section>}</div>
      </div>
    </>
  )
}

function Gate({ job }: { job: Job }) {
  const db = useDB()
  const ix = useIndex()
  const run = useRun()
  const { perms, can, margin } = useSession()
  const checks = closingChecks(db, job).filter((c) => c.applies)
  const jc = db.job_costs.find((c) => c.job_id === job.id)
  const m = jobMargin(db, job)
  const failing = checks.filter((c) => !c.ok)
  const closed = job.status === "CLOSED"
  const requestedByMe = jc?.close_requested_by === perms?.user.id
  return (
    <Section
      title={<span className="flex items-center gap-2"><Mono>{job.job_no}</Mono>{closed && <StatusBadge value="CLOSED" />}</span>}
      description={<>Pre-flight (a)–(f) · <RowLink href={`/jobs/${job.id}?tab=finance`}>open job</RowLink></>}
    >
      <ul className="space-y-2 text-sm">
        {checks.map((c) => (
          <li key={c.key} className="flex items-start gap-2">
            {c.ok ? <CheckCircle2Icon className="mt-0.5 size-4 shrink-0 text-emerald-600" aria-label="Pass" /> : <XCircleIcon className="mt-0.5 size-4 shrink-0 text-red-600" aria-label="Fail" />}
            <span className="flex-1">
              {c.label}
              <span className="block text-xs text-muted-foreground">{c.detail}</span>
            </span>
            {!c.ok && !closed && (
              <Link href={FIX[c.key](job)} className="shrink-0 text-xs text-primary hover:underline">Resolve</Link>
            )}
          </li>
        ))}
      </ul>
      <div className="mt-4 rounded-lg border p-3 text-sm">
        <div className="flex justify-between"><span className="text-muted-foreground">Service margin est. → actual</span>{margin ? <span className="tabular">{pct(m.estPct)} → {pct(m.actualPct)}</span> : <Masked />}</div>
        <div className="mt-1 flex justify-between"><span className="text-muted-foreground">Ops readiness</span><span>{jc?.close_requested_by ? `${ix.user.get(jc.close_requested_by)?.name} · ${fmtDateTime(jc.close_requested_at)}` : "Not submitted"}</span></div>
        {closed && <div className="mt-1 flex justify-between"><span className="text-muted-foreground">Closed</span><span>{fmtDateTime(job.closed_at)}</span></div>}
      </div>
      {!closed && (
        <div className="mt-4 space-y-2">
          {!jc?.close_requested_by && can("finance.job.close_request") && (
            <Button className="w-full" variant="outline" onClick={() => run((p) => requestClose(job.id, p), "Close readiness submitted to Finance")}><SendIcon /> Submit close readiness (Operations)</Button>
          )}
          {can("finance.job.close") && (
            <>
              {requestedByMe && <Callout tone="warning" title="SOD-06">You submitted readiness for this job, so someone else must close it.</Callout>}
              {failing.length > 0 && <p className="text-xs text-muted-foreground">{failing.length} check(s) still failing; closing is blocked.</p>}
              <Button className="w-full" disabled={failing.length > 0 || requestedByMe} onClick={() => run((p) => closeJob(job.id, p), "Job closed, locked and archived to WORM")}><LockKeyholeIcon /> Close &amp; lock job</Button>
            </>
          )}
        </div>
      )}
    </Section>
  )
}
