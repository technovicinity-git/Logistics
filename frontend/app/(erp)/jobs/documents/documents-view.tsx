"use client"

import { useMemo } from "react"
import { useDB } from "@/lib/store"
import { useIndex, useScopedJobs } from "@/lib/lookups"
import { DOC_LABEL } from "@/lib/jobs"
import { fmtDate, labelize } from "@/lib/format"
import { Guard } from "@/components/erp/session"
import { PageHeader, StatusBadge, Mono, Stat, Bar } from "@/components/erp/ui"
import { DataTable, opts, type Column } from "@/components/erp/data-table"

export function DocumentsQueueView() {
  return (
    <Guard cap="jobs.job.view" module="M2">
      <Queue />
    </Guard>
  )
}

function Queue() {
  const db = useDB()
  const ix = useIndex()
  const jobs = useScopedJobs()
  const rows = useMemo(
    () =>
      jobs
        .filter((j) => j.status === "ACTIVE")
        .map((j) => {
          const docs = db.job_documents.filter((d) => d.job_id === j.id)
          const v = db.document_verifications.find((x) => x.job_id === j.id)
          const missing = docs.filter((d) => d.status === "MISSING")
          const state = j.discrepancy_open ? "DISCREPANCY_OPEN" : v?.result === "WAIVED" ? "WAIVED" : v ? "PASSED" : missing.length ? "MISSING" : "PENDING"
          return { j, docs, v, missing, state, received: docs.length - missing.length }
        }),
    [jobs, db.job_documents, db.document_verifications],
  )
  type Row = (typeof rows)[number]
  const columns: Column<Row>[] = [
    { key: "job", header: "Job", cell: (r) => <Mono className="font-medium text-primary">{r.j.job_no}</Mono>, value: (r) => r.j.job_no },
    { key: "cust", header: "Customer", cell: (r) => <span className="font-medium">{ix.party.get(r.j.customer_id)?.name}</span>, value: (r) => ix.party.get(r.j.customer_id)?.name },
    {
      key: "got",
      header: "Received",
      cell: (r) => (
        <div className="flex w-32 items-center gap-2">
          <Bar value={r.received} max={r.docs.length} tone={r.missing.length ? "amber" : "green"} />
          <span className="text-xs tabular">{r.received}/{r.docs.length}</span>
        </div>
      ),
      value: (r) => r.received / (r.docs.length || 1),
    },
    { key: "miss", header: "Missing", cell: (r) => <span className="line-clamp-1 max-w-72 text-xs">{r.missing.map((d) => DOC_LABEL[d.doc_type] ?? d.doc_type).join(", ") || "—"}</span>, value: (r) => r.missing.length },
    { key: "disc", header: "Mismatched fields", cell: (r) => <span className="text-xs text-red-700">{r.v?.fields.filter((f) => !f.match).map((f) => f.field).join(", ") || ""}</span>, value: (r) => r.v?.discrepancy_count ?? 0 },
    { key: "ver", header: "Verified", cell: (r) => (r.v ? `${fmtDate(r.v.verified_at)} · ${ix.user.get(r.v.verified_by)?.name}` : "—"), value: (r) => r.v?.verified_at },
    { key: "state", header: "State", cell: (r) => <StatusBadge value={r.state} label={r.state === "PENDING" ? "Ready to verify" : r.state === "MISSING" ? "Docs missing" : undefined} />, value: (r) => r.state },
  ]
  const pending = rows.filter((r) => r.state === "PENDING").length
  return (
    <>
      <PageHeader
        eyebrow="M2 · Jobs"
        steps="Steps 5–6"
        title="Document verification"
        description="Every active job’s checklist, and the result of its four-way cross-check (LC ↔ invoice ↔ packing list ↔ transport document). An open discrepancy blocks GD filing until it’s fixed or waived."
      />
      <div className="mb-4 grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat label="Docs missing" value={rows.filter((r) => r.state === "MISSING").length} tone="warning" />
        <Stat label="Ready to verify" value={pending} />
        <Stat label="Discrepancy open" value={rows.filter((r) => r.state === "DISCREPANCY_OPEN").length} tone="critical" />
        <Stat label="Waived" value={rows.filter((r) => r.state === "WAIVED").length} hint="Compliance-approved" />
      </div>
      <DataTable
        rows={rows}
        columns={columns}
        rowKey={(r) => r.j.id}
        rowHref={(r) => `/jobs/${r.j.id}?tab=documents`}
        search={(r) => `${r.j.job_no} ${ix.party.get(r.j.customer_id)?.name}`}
        filters={[{ key: "state", label: "State", options: opts(rows.map((r) => r.state), labelize), get: (r) => r.state }]}
        exportName="document-verification"
      />
    </>
  )
}
