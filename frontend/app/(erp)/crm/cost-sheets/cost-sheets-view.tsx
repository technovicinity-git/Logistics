"use client"

import { useMemo } from "react"
import { useDB } from "@/lib/store"
import { useIndex } from "@/lib/lookups"
import { fmtDate, labelize, pct } from "@/lib/format"
import type { CostSheet } from "@/lib/types"
import { Guard, useSession } from "@/components/erp/session"
import { PageHeader, StatusBadge, Mono, Money, Masked, Stat } from "@/components/erp/ui"
import { DataTable, opts, type Column } from "@/components/erp/data-table"

export function CostSheetsView() {
  return (
    <Guard cap="crm.cost_sheet.view" module="M1">
      <CostSheets />
    </Guard>
  )
}

/** Pricing builds the sheet, so it sees buy rates; Sales sees sell only (BOPLA). */
export function useSeesCost() {
  const { margin, can } = useSession()
  return margin || can("crm.cost_sheet.create")
}

function CostSheets() {
  const db = useDB()
  const ix = useIndex()
  const { perms } = useSession()
  const seesCost = useSeesCost()
  const inqById = useMemo(() => new Map(db.inquiries.map((i) => [i.id, i])), [db.inquiries])
  const rows = useMemo(() => db.cost_sheets.filter((c) => perms!.user.branch_ids.includes(inqById.get(c.inquiry_id)?.branch_id ?? "")), [db.cost_sheets, inqById, perms])
  const below = rows.filter((c) => c.margin_pct < c.min_margin_pct && c.status !== "FROZEN").length
  const name = (c: CostSheet) => {
    const i = inqById.get(c.inquiry_id)
    return ix.party.get(i?.customer_id ?? "")?.name ?? i?.lead_name ?? "—"
  }

  const columns: Column<CostSheet>[] = [
    { key: "no", header: "Cost sheet", cell: (r) => <Mono>{r.cs_no}</Mono>, value: (r) => r.cs_no },
    { key: "inq", header: "Inquiry", cell: (r) => <Mono className="text-muted-foreground">{inqById.get(r.inquiry_id)?.inq_no}</Mono>, value: (r) => inqById.get(r.inquiry_id)?.inq_no },
    { key: "cust", header: "Customer", cell: (r) => <span className="font-medium">{name(r)}</span>, value: name },
    { key: "lines", header: "Lines", align: "right", cell: (r) => r.lines.length, value: (r) => r.lines.length },
    { key: "buy", header: "Buy", align: "right", cell: (r) => (seesCost ? <Money value={r.total_buy_bdt} /> : <Masked />), value: (r) => (seesCost ? r.total_buy_bdt : null), noExport: !seesCost },
    { key: "sell", header: "Sell", align: "right", cell: (r) => <Money value={r.total_sell_bdt} />, value: (r) => r.total_sell_bdt },
    {
      key: "margin",
      header: "Margin",
      align: "right",
      cell: (r) => (seesCost ? <span className={r.margin_pct < r.min_margin_pct ? "font-medium text-red-700 tabular" : "tabular"}>{pct(r.margin_pct)}</span> : <Masked />),
      value: (r) => (seesCost ? r.margin_pct : null),
      noExport: !seesCost,
    },
    { key: "at", header: "Created", cell: (r) => fmtDate(r.created_at), value: (r) => r.created_at },
    { key: "status", header: "Status", cell: (r) => <StatusBadge value={r.status} />, value: (r) => r.status },
  ]

  return (
    <>
      <PageHeader
        eyebrow="M1 · CRM"
        steps="Step 2"
        title="Cost sheets"
        description="Itemized buy/sell per inquiry, built from effective-dated rate cards. Below the margin floor, a sheet needs Branch Manager or Management approval before a quote can be sent (FR-CRM-004/005, SOD-01)."
      />
      <div className="mb-4 grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat label="Draft" value={rows.filter((r) => r.status === "DRAFT").length} />
        <Stat label="Awaiting approval" value={rows.filter((r) => r.status === "PENDING_APPROVAL").length} tone="warning" href="/approvals" />
        <Stat label="Below floor (open)" value={seesCost ? below : <Masked />} tone={below ? "critical" : "default"} />
        <Stat label="Frozen baselines" value={rows.filter((r) => r.status === "FROZEN").length} hint="Job Cost Baseline (Step 3)" />
      </div>
      <DataTable
        rows={rows}
        columns={columns}
        rowKey={(r) => r.id}
        rowHref={(r) => `/crm/cost-sheets/${r.id}`}
        search={(r) => `${r.cs_no} ${name(r)} ${inqById.get(r.inquiry_id)?.inq_no}`}
        filters={[{ key: "status", label: "Status", options: opts(rows.map((r) => r.status), labelize), get: (r) => r.status }]}
        exportName="cost-sheets"
      />
    </>
  )
}
