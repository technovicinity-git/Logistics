"use client"

import { useMemo } from "react"
import { useDB } from "@/lib/store"
import { useIndex } from "@/lib/lookups"
import { closeGrnVariance } from "@/lib/wms"
import { fmtDateTime, fmtDate, num, labelize } from "@/lib/format"
import { Guard, Can } from "@/components/erp/session"
import { PageHeader, StatusBadge, Mono, Stat, Section, Callout } from "@/components/erp/ui"
import { useRun } from "@/components/erp/actions"
import { Button } from "@/components/ui/button"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"

export function GrnView() {
  return (
    <Guard cap="wms.view" module="M6">
      <Grns />
    </Guard>
  )
}

function Grns() {
  const db = useDB()
  const ix = useIndex()
  const run = useRun()
  const rows = useMemo(() => [...db.grns].sort((a, b) => b.received_at.localeCompare(a.received_at)), [db.grns])
  return (
    <>
      <PageHeader
        eyebrow="M6 · Warehouse"
        steps="Step 23"
        title="Goods receipts (GRN)"
        description="Receiving against the job’s packing list: lot and expiry capture, bin put-away, and any short, excess or damaged quantity flagged for review before the GRN closes (FR-WMS-001/002)."
      />
      <div className="mb-4 grid grid-cols-2 gap-3 md:grid-cols-3">
        <Stat label="GRNs" value={rows.length} />
        <Stat label="Variance review" value={rows.filter((g) => g.status === "VARIANCE_REVIEW").length} tone="warning" />
        <Stat label="Lines received" value={rows.reduce((s, g) => s + g.lines.length, 0)} />
      </div>
      <div className="space-y-4">
        {rows.map((g) => {
          const short = g.lines.filter((l) => l.received !== l.expected || l.damage)
          return (
            <Section
              key={g.id}
              title={<span className="flex flex-wrap items-center gap-2"><Mono>{g.grn_no}</Mono><span className="text-sm font-normal text-muted-foreground">{ix.party.get(g.customer_id)?.name} · {ix.job.get(g.job_id)?.job_no}</span></span>}
              description={`${ix.warehouse.get(g.warehouse_id)?.name} · received ${fmtDateTime(g.received_at)} by ${ix.user.get(g.received_by)?.name} · ref ${g.reference}`}
              action={<StatusBadge value={g.status} />}
              contentClassName="px-0"
            >
              {g.status === "VARIANCE_REVIEW" && (
                <div className="px-4 pb-3">
                  <Callout tone="warning" title={`${short.length} line(s) differ from the packing list`} action={<Can cap="wms.grn.manage"><Button size="sm" onClick={() => run((p) => closeGrnVariance(g.id, p), "Variance accepted; customer notified")}>Accept & notify customer</Button></Can>}>
                    Survey photos are attached to the GRN; accepting records the shortage against the job for claims.
                  </Callout>
                </div>
              )}
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead className="pl-4">SKU</TableHead>
                    <TableHead>Description</TableHead>
                    <TableHead className="text-right">Expected</TableHead>
                    <TableHead className="text-right">Received</TableHead>
                    <TableHead>Lot</TableHead>
                    <TableHead>Expiry</TableHead>
                    <TableHead>Bin</TableHead>
                    <TableHead className="pr-4">Exception</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {g.lines.map((l) => (
                    <TableRow key={l.sku + l.lot_no}>
                      <TableCell className="pl-4"><Mono className="text-xs">{l.sku}</Mono></TableCell>
                      <TableCell>{l.description}</TableCell>
                      <TableCell className="text-right tabular">{num(l.expected)} {l.uom}</TableCell>
                      <TableCell className={l.received !== l.expected ? "text-right font-medium text-red-700 tabular" : "text-right tabular"}>{num(l.received)}</TableCell>
                      <TableCell><Mono className="text-xs">{l.lot_no}</Mono></TableCell>
                      <TableCell>{fmtDate(l.expiry)}</TableCell>
                      <TableCell><Mono className="text-xs">{l.bin}</Mono></TableCell>
                      <TableCell className="pr-4 text-xs">{l.damage ? labelize(l.damage) : l.received !== l.expected ? `${l.received < l.expected ? "Short" : "Excess"} ${num(Math.abs(l.expected - l.received))}` : "—"}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </Section>
          )
        })}
      </div>
    </>
  )
}
