"use client"

import { useMemo } from "react"
import { useDB } from "@/lib/store"
import { useIndex, useScopedJobIds } from "@/lib/lookups"
import { fmtDate, fmtDateTime, labelize } from "@/lib/format"
import { reference } from "@/lib/seed"
import type { BswPermit } from "@/lib/types"
import { Guard } from "@/components/erp/session"
import { PageHeader, StatusBadge, Mono, Stat, Section } from "@/components/erp/ui"
import { DataTable, opts, type Column } from "@/components/erp/data-table"
import { PermitCard } from "@/components/erp/job/documents"

export function PermitsView() {
  return (
    <Guard cap="jobs.job.view" module="M2">
      <Permits />
    </Guard>
  )
}

const status = (x: BswPermit) => (x.bsw_app_id.startsWith("(") ? "NOT_REQUESTED" : x.status)

function Permits() {
  const db = useDB()
  const ix = useIndex()
  const ids = useScopedJobIds()
  const rows = useMemo(() => db.bsw_permits.filter((x) => ids.has(x.job_id)), [db.bsw_permits, ids])
  const open = rows.filter((x) => status(x) === "QUERY" || status(x) === "NOT_REQUESTED")
  const agency = (code: string) => reference.permit_agencies.find((a) => a.code === code)?.name ?? code
  const columns: Column<BswPermit>[] = [
    { key: "agency", header: "Agency", cell: (r) => <span title={agency(r.agency)} className="rounded bg-muted px-1.5 py-0.5 text-xs font-semibold">{r.agency}</span>, value: (r) => r.agency },
    { key: "type", header: "Permit", cell: (r) => <span className="line-clamp-1 max-w-64">{r.permit_type}</span>, value: (r) => r.permit_type },
    { key: "job", header: "Job", cell: (r) => <Mono className="text-primary">{ix.job.get(r.job_id)?.job_no}</Mono>, value: (r) => ix.job.get(r.job_id)?.job_no },
    { key: "app", header: "BSW application", cell: (r) => <Mono className="text-xs">{r.bsw_app_id}</Mono>, value: (r) => r.bsw_app_id },
    { key: "sub", header: "Submitted", cell: (r) => (status(r) === "NOT_REQUESTED" ? "—" : fmtDateTime(r.submitted_at)), value: (r) => r.submitted_at },
    { key: "valid", header: "Valid to", cell: (r) => fmtDate(r.valid_to), value: (r) => r.valid_to },
    { key: "asy", header: "ASYCUDA", cell: (r) => (r.asycuda_transmitted ? <StatusBadge value="SENT" tone="green" label="Sent" /> : "—"), value: (r) => String(r.asycuda_transmitted) },
    { key: "status", header: "Status", cell: (r) => <StatusBadge value={status(r)} label={status(r) === "NOT_REQUESTED" ? "Not applied" : undefined} />, value: status },
  ]
  return (
    <>
      <PageHeader
        eyebrow="M2 · Jobs"
        steps="Step 6"
        title="BSW permits"
        description="Agency approvals (BSTI, DAE plant quarantine, DGDA, BAEC and others) applied for through the Bangladesh Single Window and transmitted to ASYCUDA World. A job’s GD can’t be filed until its permits are approved."
      />
      <div className="mb-4 grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat label="Not applied" value={rows.filter((x) => status(x) === "NOT_REQUESTED").length} />
        <Stat label="With agency" value={rows.filter((x) => status(x) === "SUBMITTED").length} />
        <Stat label="Agency query" value={rows.filter((x) => x.status === "QUERY").length} tone="warning" />
        <Stat label="Approved" value={rows.filter((x) => x.status === "APPROVED").length} tone="good" />
      </div>
      {open.length > 0 && (
        <Section title="Needs action" description="Queries to answer and applications not yet submitted" className="mb-4">
          <div className="space-y-3">
            {open.map((x) => (
              <PermitCard key={x.id} permit={x} showJob={ix.job.get(x.job_id)?.job_no} />
            ))}
          </div>
        </Section>
      )}
      <DataTable
        rows={rows}
        columns={columns}
        rowKey={(r) => r.id}
        rowHref={(r) => `/jobs/${r.job_id}?tab=documents`}
        search={(r) => `${r.agency} ${r.permit_type} ${r.bsw_app_id} ${ix.job.get(r.job_id)?.job_no}`}
        filters={[
          { key: "agency", label: "Agency", options: opts(rows.map((r) => r.agency)), get: (r) => r.agency },
          { key: "status", label: "Status", options: opts(rows.map(status), labelize), get: status },
        ]}
        exportName="bsw-permits"
      />
    </>
  )
}
