"use client"

import { useDB } from "@/lib/store"
import { useIndex } from "@/lib/lookups"
import { fmtDateTime, fmtDate, num } from "@/lib/format"
import type { Job } from "@/lib/types"
import { Section, Mono, StatusBadge, EmptyState } from "../ui"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"

export function JobWarehouse({ job }: { job: Job }) {
  const db = useDB()
  const ix = useIndex()
  const grns = db.grns.filter((g) => g.job_id === job.id)
  const lots = db.inventory_lots.filter((l) => grns.some((g) => g.lines.some((x) => x.lot_no === l.lot_no)))
  if (!grns.length) return <EmptyState title="Not received into a warehouse yet">Phase 6 runs only when warehousing is part of the job scope.</EmptyState>
  return (
    <div className="space-y-4">
      {grns.map((g) => (
        <Section key={g.id} title={<span className="flex items-center gap-2">GRN <Mono>{g.grn_no}</Mono></span>} description={`${ix.warehouse.get(g.warehouse_id)?.name} · ${fmtDateTime(g.received_at)} · ref ${g.reference}`} action={<StatusBadge value={g.status} />} contentClassName="px-0">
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
                <TableHead className="pr-4">Damage</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {g.lines.map((l) => (
                <TableRow key={l.lot_no + l.sku}>
                  <TableCell className="pl-4"><Mono>{l.sku}</Mono></TableCell>
                  <TableCell>{l.description}</TableCell>
                  <TableCell className="text-right tabular">{num(l.expected)} {l.uom}</TableCell>
                  <TableCell className={l.received !== l.expected ? "text-right font-medium text-red-700 tabular" : "text-right tabular"}>{num(l.received)}</TableCell>
                  <TableCell><Mono className="text-xs">{l.lot_no}</Mono></TableCell>
                  <TableCell>{fmtDate(l.expiry)}</TableCell>
                  <TableCell><Mono className="text-xs">{l.bin}</Mono></TableCell>
                  <TableCell className="pr-4 text-xs">{l.damage ?? "—"}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </Section>
      ))}
      {lots.length > 0 && (
        <Section title="Stock on hand">
          <ul className="divide-y text-sm">
            {lots.map((l) => (
              <li key={l.id} className="flex flex-wrap items-center gap-3 py-2">
                <Mono>{l.lot_no}</Mono>
                <span>{l.description}</span>
                <span className="text-xs text-muted-foreground">{l.bin}{l.is_bonded && " · bonded"}</span>
                <span className="ml-auto tabular">{num(l.qty_on_hand)} {l.uom}</span>
                <StatusBadge value={l.status} />
              </li>
            ))}
          </ul>
        </Section>
      )}
    </div>
  )
}
