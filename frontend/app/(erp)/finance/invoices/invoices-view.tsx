"use client"

import { useMemo } from "react"
import { useRouter } from "next/navigation"
import { FilePlus2Icon } from "lucide-react"
import { useDB } from "@/lib/store"
import { useIndex, useScopedJobIds } from "@/lib/lookups"
import { outstanding } from "@/lib/kpi"
import { draftInvoice, readyToInvoice } from "@/lib/finance"
import { fmtDate, labelize } from "@/lib/format"
import type { Invoice } from "@/lib/types"
import { Guard, Can } from "@/components/erp/session"
import { PageHeader, Section, StatusBadge, Mono, Stat, Money } from "@/components/erp/ui"
import { DataTable, opts, type Column } from "@/components/erp/data-table"
import { useRun } from "@/components/erp/actions"
import { Button } from "@/components/ui/button"

export function InvoicesView() {
  return (
    <Guard cap="finance.invoice.view" module="M7">
      <Invoices />
    </Guard>
  )
}

function Invoices() {
  const db = useDB()
  const ix = useIndex()
  const ids = useScopedJobIds()
  const run = useRun()
  const router = useRouter()
  const rows = useMemo(() => db.invoices.filter((i) => ids.has(i.job_id)).sort((a, b) => b.inv_no.localeCompare(a.inv_no)), [db.invoices, ids])
  const ready = readyToInvoice(db, ids)
  const fin = rows.filter((i) => i.status === "FINALIZED")
  const columns: Column<Invoice>[] = [
    { key: "no", header: "Invoice", cell: (r) => <Mono className="font-medium">{r.inv_no}</Mono>, value: (r) => r.inv_no },
    { key: "serial", header: "Mushak serial", cell: (r) => <Mono className="text-xs">{r.mushak_serial ?? "—"}</Mono>, value: (r) => r.mushak_serial },
    { key: "cust", header: "Customer", cell: (r) => <><span className="block max-w-52 truncate">{ix.party.get(r.customer_id)?.name}</span><Mono className="block text-[11px] text-muted-foreground">{ix.job.get(r.job_id)?.job_no}</Mono></>, value: (r) => ix.party.get(r.customer_id)?.name },
    { key: "issued", header: "Issued", cell: (r) => fmtDate(r.issued_at), value: (r) => r.issued_at },
    { key: "a", header: "Section A", align: "right", cell: (r) => <Money value={r.totals.reimbursable} decimals={0} />, value: (r) => r.totals.reimbursable },
    { key: "b", header: "Section B", align: "right", cell: (r) => <Money value={r.totals.service} decimals={0} />, value: (r) => r.totals.service },
    { key: "vat", header: "VAT", align: "right", cell: (r) => <Money value={r.totals.vat} decimals={0} />, value: (r) => r.totals.vat },
    { key: "grand", header: "Total", align: "right", cell: (r) => <Money value={r.totals.grand + (r.adjust_bdt ?? 0)} decimals={0} className="font-medium" />, value: (r) => r.totals.grand + (r.adjust_bdt ?? 0) },
    { key: "out", header: "Outstanding", align: "right", cell: (r) => <Money value={outstanding(r)} decimals={0} />, value: (r) => outstanding(r) },
    { key: "status", header: "Status", cell: (r) => <StatusBadge value={r.status} />, value: (r) => r.status },
  ]

  return (
    <>
      <PageHeader
        eyebrow="M7 · Finance"
        steps="Step 27"
        title="Invoices (Mushak 6.3)"
        description="Every invoice is split: Section A passes customs duty, port and line charges through at actuals with 0 % company VAT, each backed by a receipt; Section B carries the taxable service charges with their NBR service codes. The gapless serial is allocated only when the Finance Controller finalizes (FR-FIN-003/004)."
      />
      <div className="mb-4 grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat label="Drafts awaiting finalization" value={rows.filter((i) => i.status === "DRAFT").length} tone={rows.some((i) => i.status === "DRAFT") ? "warning" : "default"} />
        <Stat label="Finalized (FY 2026-27)" value={fin.length} />
        <Stat label="VAT output (Mushak 9.1)" value={<Money value={fin.reduce((s, i) => s + i.totals.vat, 0)} short />} hint="Sales register · this period" />
        <Stat label="Outstanding AR" value={<Money value={fin.reduce((s, i) => s + outstanding(i), 0)} short />} href="/finance/receivables" />
      </div>
      {ready.length > 0 && (
        <Section title="Ready to invoice" description="Operations complete, no invoice yet" className="mb-4">
          <ul className="divide-y text-sm">
            {ready.map((j) => (
              <li key={j.id} className="flex flex-wrap items-center gap-3 py-2">
                <Mono className="font-medium">{j.job_no}</Mono>
                <span>{ix.party.get(j.customer_id)?.name}</span>
                <StatusBadge value={j.stage} />
                <Can cap="finance.invoice.create" fallback={<span className="ml-auto text-xs text-muted-foreground">Accounts drafts the invoice</span>}>
                  <Button
                    size="sm"
                    className="ml-auto"
                    onClick={async () => {
                      let newId: string | undefined
                      const ok = await run((p) => {
                        const r = draftInvoice(j.id, p)
                        newId = r.id
                        return r.error
                      }, "Draft invoice created")
                      if (ok && newId) router.push(`/finance/invoices/${newId}`)
                    }}
                  >
                    <FilePlus2Icon /> Draft split invoice
                  </Button>
                </Can>
              </li>
            ))}
          </ul>
        </Section>
      )}
      <DataTable
        rows={rows}
        columns={columns}
        rowKey={(r) => r.id}
        rowHref={(r) => `/finance/invoices/${r.id}`}
        search={(r) => `${r.inv_no} ${r.mushak_serial ?? ""} ${ix.party.get(r.customer_id)?.name} ${ix.job.get(r.job_id)?.job_no}`}
        filters={[
          { key: "status", label: "Status", options: opts(rows.map((r) => r.status), labelize), get: (r) => r.status },
          { key: "branch", label: "Branch", options: opts(rows.map((r) => r.branch_id), (v) => ix.branch.get(v)?.name ?? v), get: (r) => r.branch_id },
        ]}
        exportName="sales-register"
      />
    </>
  )
}
