"use client"

import { useMemo } from "react"
import { useDB } from "@/lib/store"
import { useIndex } from "@/lib/lookups"
import { fmtDate, num, labelize, daysUntil } from "@/lib/format"
import type { BondEntry } from "@/lib/types"
import { Guard } from "@/components/erp/session"
import { PageHeader, StatusBadge, Mono, Stat, Section, Bar } from "@/components/erp/ui"
import { DataTable, opts, type Column } from "@/components/erp/data-table"

export function BondView() {
  return (
    <Guard cap="wms.bond.view" module="M6">
      <Bond />
    </Guard>
  )
}

function Bond() {
  const db = useDB()
  const ix = useIndex()
  const ud = db.ud_up
  const rows = useMemo(() => [...db.bond_register].sort((a, b) => b.date.localeCompare(a.date)), [db.bond_register])
  const columns: Column<BondEntry>[] = [
    { key: "date", header: "Date", cell: (r) => fmtDate(r.date), value: (r) => r.date },
    { key: "type", header: "Entry", cell: (r) => <StatusBadge value={r.entry_type} tone={r.qty >= 0 ? "blue" : "violet"} label={labelize(r.entry_type)} />, value: (r) => r.entry_type },
    { key: "cust", header: "Bonded unit", cell: (r) => <span className="text-xs">{ix.party.get(r.customer_id)?.name}</span>, value: (r) => ix.party.get(r.customer_id)?.name },
    { key: "mat", header: "Material", cell: (r) => <span className="line-clamp-2 max-w-72 text-xs">{r.material}</span>, value: (r) => r.material },
    { key: "doc", header: "Reference", cell: (r) => <Mono className="text-xs">{r.ref_doc}</Mono>, value: (r) => r.ref_doc },
    { key: "ud", header: "UD / UP", cell: (r) => <Mono className="text-[11px] text-muted-foreground">{r.ud_up_ref}</Mono>, value: (r) => r.ud_up_ref },
    { key: "qty", header: "Qty", align: "right", cell: (r) => <span className={r.qty < 0 ? "tabular text-violet-700" : "tabular"}>{r.qty > 0 ? "+" : "−"}{num(Math.abs(r.qty))} {r.uom}</span>, value: (r) => r.qty },
    { key: "bal", header: "Balance", align: "right", cell: (r) => <span className="font-medium tabular">{num(r.balance_after)} {r.uom}</span>, value: (r) => r.balance_after },
  ]
  return (
    <>
      <PageHeader
        eyebrow="M6 · Warehouse"
        steps="Step 25"
        title="Bond register & UD/UP"
        description="Every in-bond receipt, consumption (with the input-output coefficient and allowed wastage), export and transfer against the Utilization Declaration / Permission issued by BGMEA, BKMEA or BEPZA. Balances must reconcile with the Customs Bond Management System before the annual bond audit (FR-WMS-005/006)."
      />
      <div className="mb-4 grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat label="Active UD/UP" value={ud.filter((u) => (daysUntil(u.valid_until) ?? 0) > 0).length} />
        <Stat label="≥ 80 % utilized" value={ud.filter((u) => u.utilized_qty / u.authorized_qty >= 0.8).length} tone="warning" />
        <Stat label="Expiring ≤ 60 days" value={ud.filter((u) => (daysUntil(u.valid_until) ?? 999) <= 60).length} tone="warning" />
        <Stat label="Register entries" value={rows.length} />
      </div>
      <Section title="Utilization declarations / permissions" className="mb-4">
        <div className="grid gap-3 lg:grid-cols-2">
          {ud.map((u) => {
            const pct = u.utilized_qty / u.authorized_qty
            return (
              <div key={u.id} className="rounded-lg border p-3 text-sm">
                <div className="flex flex-wrap items-center gap-2">
                  <StatusBadge value={u.type} tone="violet" label={u.type} />
                  <Mono className="font-medium">{u.ref_no}</Mono>
                  <span className="ml-auto text-xs text-muted-foreground">{u.issued_by} · valid to {fmtDate(u.valid_until)}</span>
                </div>
                <div className="mt-1 text-xs text-muted-foreground">{ix.party.get(u.customer_id)?.name} · {u.material} · {u.export_lc}</div>
                <div className="mt-2 flex items-center gap-2">
                  <Bar value={u.utilized_qty} max={u.authorized_qty} tone={pct >= 0.9 ? "red" : pct >= 0.8 ? "amber" : "blue"} />
                  <span className="w-44 text-right text-xs tabular">{num(u.utilized_qty)} / {num(u.authorized_qty)} {u.uom}</span>
                </div>
                <div className="mt-1 text-xs">Remaining entitlement: <b className="tabular">{num(u.authorized_qty - u.utilized_qty)} {u.uom}</b></div>
              </div>
            )
          })}
        </div>
      </Section>
      <DataTable
        rows={rows}
        columns={columns}
        rowKey={(r) => r.id}
        search={(r) => `${r.material} ${r.ref_doc} ${r.ud_up_ref}`}
        filters={[
          { key: "type", label: "Entry", options: opts(rows.map((r) => r.entry_type), labelize), get: (r) => r.entry_type },
          { key: "cust", label: "Unit", options: opts(rows.map((r) => r.customer_id), (v) => ix.party.get(v)?.name ?? v), get: (r) => r.customer_id },
        ]}
        exportName="bond-register"
      />
    </>
  )
}
