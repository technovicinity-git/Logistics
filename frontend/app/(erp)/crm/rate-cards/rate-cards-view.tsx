"use client"

import { useDB } from "@/lib/store"
import { useIndex, placeName } from "@/lib/lookups"
import { DEMO_NOW } from "@/lib/clock"
import { fmtDate, labelize, num, daysUntil } from "@/lib/format"
import type { RateCard } from "@/lib/types"
import { Guard } from "@/components/erp/session"
import { PageHeader, StatusBadge, Stat, Callout } from "@/components/erp/ui"
import { DataTable, opts, type Column } from "@/components/erp/data-table"

export function RateCardsView() {
  return (
    <Guard cap="crm.rate_card.view" module="M1">
      <RateCards />
    </Guard>
  )
}

const validity = (r: RateCard) => {
  const today = DEMO_NOW.toISOString().slice(0, 10)
  if (r.valid_from > today) return "UPCOMING"
  if (r.valid_to < today) return "EXPIRED"
  return (daysUntil(r.valid_to) ?? 99) <= 14 ? "EXPIRING" : "VALID"
}

function RateCards() {
  const db = useDB()
  const ix = useIndex()
  const rows = db.rate_cards
  const counts = (s: string) => rows.filter((r) => validity(r) === s).length
  const columns: Column<RateCard>[] = [
    { key: "type", header: "Type", cell: (r) => labelize(r.type), value: (r) => r.type },
    { key: "vendor", header: "Vendor", cell: (r) => <span className="font-medium">{ix.party.get(r.vendor_id)?.name}</span>, value: (r) => ix.party.get(r.vendor_id)?.name },
    { key: "lane", header: "Lane", cell: (r) => <span className="whitespace-nowrap">{placeName(ix, r.origin)} → {placeName(ix, r.destination)}</span>, value: (r) => `${r.origin} ${r.destination}` },
    { key: "unit", header: "Unit", cell: (r) => r.unit, value: (r) => r.unit },
    { key: "rate", header: "Base rate", align: "right", cell: (r) => <span className="tabular">{r.currency} {num(r.rate, 2, "intl")}</span>, value: (r) => r.rate },
    {
      key: "sur",
      header: "Surcharges",
      cell: (r) => (r.surcharges.length ? <span className="text-xs">{r.surcharges.map((s) => `${s.code} ${num(s.amount, 0, "intl")}`).join(" · ")}</span> : "—"),
      value: (r) => r.surcharges.reduce((s, x) => s + x.amount, 0),
    },
    { key: "all", header: "All-in", align: "right", cell: (r) => <span className="font-medium tabular">{r.currency} {num(r.rate + r.surcharges.reduce((s, x) => s + x.amount, 0), 2, "intl")}</span>, value: (r) => r.rate + r.surcharges.reduce((s, x) => s + x.amount, 0) },
    { key: "free", header: "Free days", align: "right", cell: (r) => r.free_days ?? "—", value: (r) => r.free_days },
    { key: "from", header: "Valid", cell: (r) => <span className="whitespace-nowrap text-xs">{fmtDate(r.valid_from)} – {fmtDate(r.valid_to)}</span>, value: (r) => r.valid_to },
    { key: "status", header: "Status", cell: (r) => <StatusBadge value={validity(r)} />, value: validity },
  ]
  return (
    <>
      <PageHeader
        eyebrow="M1 · CRM"
        steps="Step 2"
        title="Rate cards"
        description="Effective-dated buy rates from carriers, airlines, truckers and CFS operators. Cost sheets pick the rate valid on the quote date; expired cards are kept for audit and never edited in place."
      />
      <div className="mb-4 grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat label="Valid" value={counts("VALID")} tone="good" />
        <Stat label="Expiring ≤ 14 days" value={counts("EXPIRING")} tone="warning" />
        <Stat label="Expired" value={counts("EXPIRED")} />
        <Stat label="Upcoming" value={counts("UPCOMING")} />
      </div>
      {counts("EXPIRING") > 0 && (
        <div className="mb-4">
          <Callout tone="warning" title="Renew expiring cards before quoting long lead-time shipments">
            Quotes cost on a card that expires before the ETD should carry a rate-validity clause.
          </Callout>
        </div>
      )}
      <DataTable
        rows={rows}
        columns={columns}
        rowKey={(r) => r.id}
        search={(r) => `${r.type} ${ix.party.get(r.vendor_id)?.name} ${r.origin} ${r.destination}`}
        filters={[
          { key: "type", label: "Type", options: opts(rows.map((r) => r.type), labelize), get: (r) => r.type },
          { key: "status", label: "Status", options: opts(rows.map(validity), labelize), get: validity },
        ]}
        exportName="rate-cards"
      />
    </>
  )
}
