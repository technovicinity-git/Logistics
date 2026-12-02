"use client"

import { useMemo } from "react"
import { useDB } from "@/lib/store"
import { useIndex } from "@/lib/lookups"
import { expiryState, fefo, setLotStatus } from "@/lib/wms"
import { fmtDate, num, labelize } from "@/lib/format"
import type { InventoryLot } from "@/lib/types"
import { Guard, Can } from "@/components/erp/session"
import { PageHeader, StatusBadge, Mono, Stat, Section } from "@/components/erp/ui"
import { DataTable, opts, type Column } from "@/components/erp/data-table"
import { useRun } from "@/components/erp/actions"
import { Button } from "@/components/ui/button"

export function InventoryView() {
  return (
    <Guard cap="wms.view" module="M6">
      <Inventory />
    </Guard>
  )
}

function Inventory() {
  const db = useDB()
  const ix = useIndex()
  const run = useRun()
  const rows = db.inventory_lots
  const order = useMemo(() => fefo(rows).filter((l) => l.expiry_date), [rows])
  const exp = (l: InventoryLot) => expiryState(l)
  const columns: Column<InventoryLot>[] = [
    { key: "sku", header: "SKU", cell: (r) => <Mono className="text-xs">{r.sku}</Mono>, value: (r) => r.sku },
    { key: "desc", header: "Description", cell: (r) => <span className="line-clamp-1 max-w-60">{r.description}</span>, value: (r) => r.description },
    { key: "cust", header: "Owner", cell: (r) => <span className="text-xs">{ix.party.get(r.customer_id)?.name}</span>, value: (r) => ix.party.get(r.customer_id)?.name },
    { key: "wh", header: "Warehouse", cell: (r) => <span className="text-xs">{ix.warehouse.get(r.warehouse_id)?.code}</span>, value: (r) => ix.warehouse.get(r.warehouse_id)?.code },
    { key: "lot", header: "Lot", cell: (r) => <Mono className="text-xs">{r.lot_no}</Mono>, value: (r) => r.lot_no },
    { key: "bin", header: "Bin", cell: (r) => <Mono className="text-xs">{r.bin}</Mono>, value: (r) => r.bin },
    { key: "qty", header: "On hand", align: "right", cell: (r) => <span className="tabular">{num(r.qty_on_hand)} {r.uom}</span>, value: (r) => r.qty_on_hand },
    { key: "rcv", header: "Received", cell: (r) => <span className="text-xs">{fmtDate(r.received_at)}</span>, value: (r) => r.received_at },
    { key: "exp", header: "Expiry", cell: (r) => (r.expiry_date ? <StatusBadge value={exp(r) === "VALID" ? "VALID" : exp(r)} label={fmtDate(r.expiry_date)} /> : "—"), value: (r) => r.expiry_date ?? "9999" },
    { key: "bond", header: "Bonded", cell: (r) => (r.is_bonded ? "Yes" : "—"), value: (r) => String(r.is_bonded) },
    {
      key: "st",
      header: "Status",
      cell: (r) => (
        <span className="flex items-center gap-1.5">
          <StatusBadge value={r.status} />
          <Can cap="wms.grn.manage">
            {r.status === "AVAILABLE" && <Button size="xs" variant="ghost" onClick={(e) => { e.stopPropagation(); run((p) => setLotStatus(r.id, "QUARANTINE", p), `${r.lot_no} quarantined`) }}>Hold</Button>}
            {r.status === "QUARANTINE" && <Button size="xs" variant="ghost" onClick={(e) => { e.stopPropagation(); run((p) => setLotStatus(r.id, "AVAILABLE", p), `${r.lot_no} released`) }}>Release</Button>}
          </Can>
        </span>
      ),
      value: (r) => r.status,
    },
  ]
  return (
    <>
      <PageHeader
        eyebrow="M6 · Warehouse"
        steps="Step 24"
        title="Inventory"
        description="Lot-level stock by owner and bin. Picking follows FEFO (first-expired, first-out) for dated goods and FIFO otherwise; expiring lots are flagged 30 days ahead and quarantined lots can’t be picked (FR-WMS-003/004)."
      />
      <div className="mb-4 grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat label="Lots" value={rows.length} />
        <Stat label="Expiring ≤ 30 days" value={rows.filter((l) => exp(l) === "EXPIRING").length} tone="warning" />
        <Stat label="Quarantined" value={rows.filter((l) => l.status === "QUARANTINE").length} tone="critical" />
        <Stat label="Bonded lots" value={rows.filter((l) => l.is_bonded).length} href="/warehouse/bond" />
      </div>
      {order.length > 0 && (
        <Section title="FEFO pick sequence" description="Dated, available lots in the order they must leave" className="mb-4">
          <ol className="flex flex-wrap gap-2 text-sm">
            {order.map((l, i) => (
              <li key={l.id} className="flex items-center gap-2 rounded-lg border px-2.5 py-1.5">
                <span className="flex size-5 items-center justify-center rounded-full bg-primary text-[10px] font-semibold text-white">{i + 1}</span>
                <Mono className="text-xs">{l.lot_no}</Mono>
                <span className="text-xs text-muted-foreground">{l.sku} · {num(l.qty_on_hand)} {l.uom} · exp {fmtDate(l.expiry_date)}</span>
              </li>
            ))}
          </ol>
        </Section>
      )}
      <DataTable
        rows={rows}
        columns={columns}
        rowKey={(r) => r.id}
        search={(r) => `${r.sku} ${r.description} ${r.lot_no} ${r.bin} ${ix.party.get(r.customer_id)?.name}`}
        filters={[
          { key: "wh", label: "Warehouse", options: opts(rows.map((r) => r.warehouse_id), (v) => ix.warehouse.get(v)?.code ?? v), get: (r) => r.warehouse_id },
          { key: "st", label: "Status", options: opts(rows.map((r) => r.status), labelize), get: (r) => r.status },
          { key: "exp", label: "Expiry", options: opts(rows.map(exp), labelize), get: exp },
        ]}
        exportName="inventory"
      />
    </>
  )
}
