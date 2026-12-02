"use client"

import { useMemo } from "react"
import { FileInputIcon } from "lucide-react"
import { useDB, nowISO } from "@/lib/store"
import { useIndex, useScopedJobs } from "@/lib/lookups"
import { lodgeGD, gdDeadlineState } from "@/lib/customs"
import { workingDaysSince } from "@/lib/alerts"
import { canFileGD } from "@/lib/workflow"
import { fmtDateTime, labelize } from "@/lib/format"
import type { Declaration } from "@/lib/types"
import { Guard, Can } from "@/components/erp/session"
import { PageHeader, StatusBadge, Mono, Stat, Money, Section } from "@/components/erp/ui"
import { DataTable, opts, type Column } from "@/components/erp/data-table"
import { useRun } from "@/components/erp/actions"
import { Button } from "@/components/ui/button"

export function DeclarationsView() {
  return (
    <Guard cap="customs.view" module="M4">
      <Declarations />
    </Guard>
  )
}

function Declarations() {
  const db = useDB()
  const ix = useIndex()
  const jobs = useScopedJobs()
  const run = useRun()
  const ids = useMemo(() => new Set(jobs.map((j) => j.id)), [jobs])
  const rows = useMemo(() => db.declarations.filter((d) => ids.has(d.job_id)), [db.declarations, ids])
  const now = new Date(nowISO())
  const awaiting = jobs.filter((j) => j.direction === "IMPORT" && j.stage === "ARRIVED" && !rows.some((d) => d.job_id === j.id))
  const columns: Column<Declaration>[] = [
    { key: "c", header: "C-number", cell: (r) => <Mono className="font-semibold">{r.c_number}</Mono>, value: (r) => r.c_number },
    { key: "job", header: "Job", cell: (r) => <Mono className="text-primary">{ix.job.get(r.job_id)?.job_no}</Mono>, value: (r) => ix.job.get(r.job_id)?.job_no },
    { key: "type", header: "Type", cell: (r) => r.gd_type, value: (r) => r.gd_type },
    { key: "office", header: "Office", cell: (r) => <span className="text-xs">{r.customs_office}</span>, value: (r) => r.customs_office },
    { key: "lane", header: "Lane", cell: (r) => <StatusBadge value={r.lane} />, value: (r) => r.lane },
    { key: "lodged", header: "Lodged", cell: (r) => <span className="text-xs whitespace-nowrap">{fmtDateTime(r.lodged_at)}{r.unloaded_at && <span className="text-muted-foreground"> · day {workingDaysSince(r.unloaded_at, new Date(r.lodged_at))}</span>}</span>, value: (r) => r.lodged_at },
    { key: "q", header: "Queries", align: "right", cell: (r) => r.queries.length || "—", value: (r) => r.queries.length },
    { key: "duty", header: "Assessed duty", align: "right", cell: (r) => (r.duty ? <Money value={r.duty.total} /> : "—"), value: (r) => r.duty?.total },
    { key: "tti", header: "TTI", align: "right", cell: (r) => (r.duty ? `${r.duty.tti_pct.toFixed(2)}%` : "—"), value: (r) => r.duty?.tti_pct },
    { key: "status", header: "Status", cell: (r) => <StatusBadge value={r.status} />, value: (r) => r.status },
  ]
  return (
    <>
      <PageHeader
        eyebrow="M4 · Customs"
        steps="Steps 12–13"
        title="Goods declarations"
        description="Bills of Entry / Export lodged in ASYCUDA World. Imports must be lodged within 5 working days of unloading (alerts on day 3 and day 4); assessment queries and lane selection are tracked here (FR-CUS-003/004)."
      />
      <div className="mb-4 grid grid-cols-2 gap-3 md:grid-cols-5">
        <Stat label="Awaiting lodgement" value={awaiting.length} tone={awaiting.length ? "warning" : "default"} />
        <Stat label="Lodged" value={rows.filter((r) => r.status === "LODGED").length} />
        <Stat label="Assessed, unpaid" value={rows.filter((r) => r.status === "ASSESSED").length} tone="warning" href="/customs/duty-payments" />
        <Stat label="Red lane" value={rows.filter((r) => r.lane === "RED").length} tone="critical" />
        <Stat label="Released" value={rows.filter((r) => r.status === "RELEASED").length} tone="good" />
      </div>
      {awaiting.length > 0 && (
        <Section title="Awaiting lodgement" description="Customs Act 2023 s.82 · working days since unloading (Friday excluded)" className="mb-4">
          <ul className="divide-y text-sm">
            {awaiting.map((j) => {
              const day = j.landed_at ? workingDaysSince(j.landed_at, now) : 0
              const st = gdDeadlineState({ unloaded_at: j.landed_at, lodged_at: "", status: "DRAFT" }, now)
              const block = canFileGD(db, j)
              return (
                <li key={j.id} className="flex flex-wrap items-center gap-3 py-2">
                  <Mono className="font-medium">{j.job_no}</Mono>
                  <span>{ix.party.get(j.customer_id)?.name}</span>
                  <StatusBadge value={st.state === "OVERDUE" ? "RED" : st.state === "DUE" ? "T48" : "UPCOMING"} label={`Working day ${day} of 5`} />
                  {block && <span className="text-xs text-red-700">{block}</span>}
                  <Can cap="customs.gd.file">
                    <Button size="sm" className="ml-auto" disabled={!!block} onClick={() => run((p) => lodgeGD(j.id, p), "GD lodged in ASYCUDA World")}>
                      <FileInputIcon /> Lodge GD
                    </Button>
                  </Can>
                </li>
              )
            })}
          </ul>
        </Section>
      )}
      <DataTable
        rows={rows}
        columns={columns}
        rowKey={(r) => r.id}
        rowHref={(r) => `/jobs/${r.job_id}?tab=customs`}
        search={(r) => `${r.c_number} ${ix.job.get(r.job_id)?.job_no} ${r.items.map((i) => i.hs_code).join(" ")}`}
        filters={[
          { key: "status", label: "Status", options: opts(rows.map((r) => r.status), labelize), get: (r) => r.status },
          { key: "lane", label: "Lane", options: opts(rows.map((r) => r.lane), labelize), get: (r) => r.lane },
          { key: "office", label: "Office", options: opts(rows.map((r) => r.customs_office)), get: (r) => r.customs_office },
        ]}
        exportName="declarations"
      />
    </>
  )
}
