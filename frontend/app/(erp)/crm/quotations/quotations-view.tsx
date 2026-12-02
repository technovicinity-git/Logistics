"use client"

import { useMemo } from "react"
import { useDB } from "@/lib/store"
import { useIndex } from "@/lib/lookups"
import { fmtDate, labelize, daysUntil } from "@/lib/format"
import type { Quotation } from "@/lib/types"
import { Guard, useSession } from "@/components/erp/session"
import { PageHeader, StatusBadge, Mono, Money, Stat } from "@/components/erp/ui"
import { DataTable, opts, type Column } from "@/components/erp/data-table"

export function QuotationsView() {
  return (
    <Guard cap="crm.quotation.view" module="M1">
      <Quotations />
    </Guard>
  )
}

function Quotations() {
  const db = useDB()
  const ix = useIndex()
  const { perms } = useSession()
  const inqById = useMemo(() => new Map(db.inquiries.map((i) => [i.id, i])), [db.inquiries])
  const rows = useMemo(() => db.quotations.filter((q) => perms!.user.branch_ids.includes(inqById.get(q.inquiry_id)?.branch_id ?? "")), [db.quotations, inqById, perms])
  const jobByQuote = useMemo(() => new Map(db.jobs.map((j) => [j.quotation_id, j])), [db.jobs])
  const open = rows.filter((q) => q.status === "SENT" || q.status === "NEGOTIATION" || q.status === "DRAFT")
  const name = (q: Quotation) => ix.party.get(q.customer_id ?? "")?.name ?? inqById.get(q.inquiry_id)?.lead_name ?? "—"

  const columns: Column<Quotation>[] = [
    { key: "no", header: "Quotation", cell: (r) => <Mono>{r.qt_no}</Mono>, value: (r) => r.qt_no },
    { key: "cust", header: "Customer", cell: (r) => <span className="font-medium">{name(r)}</span>, value: name },
    { key: "com", header: "Commodity", cell: (r) => <span className="line-clamp-1 max-w-52">{inqById.get(r.inquiry_id)?.commodity}</span>, value: (r) => inqById.get(r.inquiry_id)?.commodity },
    { key: "reimb", header: "Pass-through", align: "right", cell: (r) => <Money value={r.reimbursable_estimate_bdt} />, value: (r) => r.reimbursable_estimate_bdt },
    { key: "svc", header: "Service fee", align: "right", cell: (r) => <Money value={r.service_fee_bdt} />, value: (r) => r.service_fee_bdt },
    { key: "total", header: "Total incl. VAT", align: "right", cell: (r) => <Money value={r.total_bdt} className="font-medium" />, value: (r) => r.total_bdt },
    {
      key: "valid",
      header: "Valid until",
      cell: (r) => {
        const d = daysUntil(r.valid_until)
        const live = r.status === "SENT" || r.status === "NEGOTIATION"
        return <span className={live && d != null && d < 3 ? "text-amber-700" : undefined}>{fmtDate(r.valid_until)}</span>
      },
      value: (r) => r.valid_until,
    },
    { key: "gate", header: "Credit gate", cell: (r) => <StatusBadge value={r.credit_gate ?? "PASSED"} />, value: (r) => r.credit_gate },
    { key: "job", header: "Job", cell: (r) => <Mono className="text-muted-foreground">{jobByQuote.get(r.id)?.job_no ?? "—"}</Mono>, value: (r) => jobByQuote.get(r.id)?.job_no },
    { key: "status", header: "Status", cell: (r) => <StatusBadge value={r.status} />, value: (r) => r.status },
  ]

  return (
    <>
      <PageHeader
        eyebrow="M1 · CRM"
        steps="Step 3"
        title="Quotations"
        description="Versioned quotes that keep pass-through costs separate from taxable agency fees. A won quote freezes its cost sheet as the job baseline and opens a job in one click (FR-CRM-006/008)."
      />
      <div className="mb-4 grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat label="Open quotes" value={open.length} />
        <Stat label="Open pipeline" value={<Money value={open.reduce((s, q) => s + q.total_bdt, 0)} short />} />
        <Stat label="Credit-gate blocked" value={rows.filter((q) => q.credit_gate === "BLOCKED").length} tone="critical" href="/approvals" />
        <Stat label="Won (not yet converted)" value={rows.filter((q) => q.status === "WON" && !jobByQuote.has(q.id)).length} tone="good" />
      </div>
      <DataTable
        rows={rows}
        columns={columns}
        rowKey={(r) => r.id}
        rowHref={(r) => `/crm/quotations/${r.id}`}
        search={(r) => `${r.qt_no} ${name(r)} ${r.work_order_no ?? ""}`}
        filters={[
          { key: "status", label: "Status", options: opts(rows.map((r) => r.status), labelize), get: (r) => r.status },
          { key: "gate", label: "Credit gate", options: opts(rows.map((r) => r.credit_gate ?? "PASSED"), labelize), get: (r) => r.credit_gate ?? "PASSED" },
        ]}
        exportName="quotations"
      />
    </>
  )
}
