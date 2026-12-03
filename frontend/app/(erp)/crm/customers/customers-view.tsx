"use client"

import { useMemo, useState } from "react"
import { useRouter } from "next/navigation"
import { PlusIcon } from "lucide-react"
import { useDB } from "@/lib/store"
import { useIndex } from "@/lib/lookups"
import { creditGate } from "@/lib/crm"
import { outstanding } from "@/lib/kpi"

import { Guard, useSession, Can } from "@/components/erp/session"
import { CustomerDialog } from "@/components/erp/customer-dialog"
import { Button } from "@/components/ui/button"
import { PageHeader, StatusBadge, Mono, Money, Bar, Stat } from "@/components/erp/ui"
import { DataTable, opts, type Column } from "@/components/erp/data-table"
import { labelize } from "@/lib/format"

export function CustomersView() {
  return (
    <Guard cap="crm.customer.view">
      <Customers />
    </Guard>
  )
}

function Customers() {
  const db = useDB()
  const ix = useIndex()
  const { perms } = useSession()
  const router = useRouter()
  const [open, setOpen] = useState(false)
  const rows = useMemo(() => {
    return db.parties
      .filter((p) => p.type === "CUSTOMER" && perms!.user.branch_ids.includes(p.branch_id))
      .map((p) => {
        const ar = db.invoices.filter((i) => i.customer_id === p.id).reduce((s, i) => s + outstanding(i), 0)
        const gate = creditGate(db, p.id, 0, "IMPORT")
        return { p, ar, gate, jobs: db.jobs.filter((j) => j.customer_id === p.id && j.status === "ACTIVE").length }
      })
  }, [db, perms])
  type Row = (typeof rows)[number]

  const columns: Column<Row>[] = [
    { key: "code", header: "Code", cell: (r) => <Mono>{r.p.code}</Mono>, value: (r) => r.p.code },
    { key: "name", header: "Customer", cell: (r) => <span className="font-medium">{r.p.name}</span>, value: (r) => r.p.name },
    { key: "class", header: "Importer class", cell: (r) => labelize(r.p.importer_class), value: (r) => r.p.importer_class },
    { key: "tier", header: "Tier", cell: (r) => r.p.tier ?? "—", value: (r) => r.p.tier },
    { key: "branch", header: "Branch", cell: (r) => ix.branch.get(r.p.branch_id)?.code, value: (r) => ix.branch.get(r.p.branch_id)?.code },
    { key: "jobs", header: "Active jobs", align: "right", cell: (r) => r.jobs, value: (r) => r.jobs },
    { key: "ar", header: "AR outstanding", align: "right", cell: (r) => <Money value={r.ar} />, value: (r) => r.ar },
    {
      key: "util",
      header: "Credit used",
      cell: (r) => (
        <div className="flex w-36 items-center gap-2">
          <Bar value={r.gate.exposure} max={r.p.credit_limit_bdt ?? 1} tone={r.gate.exposure > (r.p.credit_limit_bdt ?? 0) ? "red" : r.gate.exposure > (r.p.credit_limit_bdt ?? 0) * 0.8 ? "amber" : "blue"} />
          <span className="w-10 text-right text-xs tabular">{Math.round((r.gate.exposure / (r.p.credit_limit_bdt || 1)) * 100)}%</span>
        </div>
      ),
      value: (r) => r.gate.exposure / (r.p.credit_limit_bdt || 1),
    },
    { key: "gate", header: "KYC & credit", cell: (r) => <StatusBadge value={r.gate.ok ? "PASSED" : "BLOCKED"} />, value: (r) => (r.gate.ok ? "PASSED" : "BLOCKED") },
  ]

  return (
    <>
      <PageHeader
        eyebrow="M1 · CRM"
        title="Customers"
        description="Customer master with KYC (BIN, TIN, trade licence, IRC/ERC), credit limits and live exposure against the Credit & KYC gate (FR-CRM-007)."
        actions={
          <Can cap="crm.customer.create">
            <Button onClick={() => setOpen(true)}><PlusIcon /> New customer</Button>
          </Can>
        }
      />
      <CustomerDialog open={open} onOpenChange={setOpen} mode={{ kind: "create", branchId: perms?.user.branch_ids[0] }} onSaved={(id) => router.push(`/crm/customers/${id}`)} />
      <div className="mb-4 grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat label="Customers" value={rows.length} />
        <Stat label="Gate blocked" value={rows.filter((r) => !r.gate.ok).length} tone="critical" />
        <Stat label="Total AR" value={<Money value={rows.reduce((s, r) => s + r.ar, 0)} short />} href="/finance/receivables" />
        <Stat label="AEO / bonded" value={`${rows.filter((r) => r.p.aeo_status).length} / ${rows.filter((r) => r.p.bonded).length}`} />
      </div>
      <DataTable
        rows={rows}
        columns={columns}
        rowKey={(r) => r.p.id}
        rowHref={(r) => `/crm/customers/${r.p.id}`}
        search={(r) => `${r.p.code} ${r.p.name} ${r.p.bin_no} ${r.p.tin_no}`}
        filters={[
          { key: "class", label: "Importer class", options: opts(rows.map((r) => r.p.importer_class ?? ""), labelize), get: (r) => r.p.importer_class },
          { key: "gate", label: "Gate", options: [{ value: "PASSED", label: "Passed" }, { value: "BLOCKED", label: "Blocked" }], get: (r) => (r.gate.ok ? "PASSED" : "BLOCKED") },
        ]}
        exportName="customers"
      />
    </>
  )
}
