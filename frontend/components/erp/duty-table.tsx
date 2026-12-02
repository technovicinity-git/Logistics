"use client"

import type { DutyResult, DutyRates } from "@/lib/types"
import { pct } from "@/lib/format"
import { Money } from "./ui"
import { Table, TableBody, TableCell, TableFooter, TableHead, TableHeader, TableRow } from "@/components/ui/table"

/** Six-layer cascade: each layer's base is shown so an officer can re-trace the assessment. */
export function DutyTable({ r, rates }: { r: DutyResult; rates?: DutyRates }) {
  const rows: [string, string, number, string, number | undefined][] = [
    ["CD", "Customs duty", r.cd, "AV", rates?.cd],
    ["RD", "Regulatory duty", r.rd, "AV", rates?.rd],
    ["SD", "Supplementary duty", r.sd, "AV + CD + RD", rates?.sd],
    ["VAT", "Import VAT", r.vat, "AV + CD + RD + SD", rates?.vat],
    ["AT", "Advance tax", r.at, "AV + CD + RD + SD", rates?.at],
    ["AIT", "Advance income tax", r.ait, "AV", rates?.ait],
  ]
  return (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead className="pl-4">Layer</TableHead>
          <TableHead>Base</TableHead>
          {rates && <TableHead className="text-right">Rate</TableHead>}
          <TableHead className="pr-4 text-right">Amount (BDT)</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        <TableRow>
          <TableCell className="pl-4 text-muted-foreground">CIF value in BDT</TableCell>
          <TableCell />
          {rates && <TableCell />}
          <TableCell className="pr-4 text-right"><Money value={r.cif_bdt} /></TableCell>
        </TableRow>
        <TableRow>
          <TableCell className="pl-4 text-muted-foreground">Assessable value (CIF + 1 % landing)</TableCell>
          <TableCell />
          {rates && <TableCell />}
          <TableCell className="pr-4 text-right font-medium"><Money value={r.av_bdt} /></TableCell>
        </TableRow>
        {rows.map(([k, name, v, base, rate]) => (
          <TableRow key={k}>
            <TableCell className="pl-4"><span className="font-medium">{k}</span> <span className="text-muted-foreground">· {name}</span></TableCell>
            <TableCell className="text-xs text-muted-foreground">{base}</TableCell>
            {rates && <TableCell className="text-right tabular">{rate == null ? "—" : `${rate}%`}</TableCell>}
            <TableCell className="pr-4 text-right"><Money value={v} /></TableCell>
          </TableRow>
        ))}
      </TableBody>
      <TableFooter>
        <TableRow>
          <TableCell className="pl-4 font-semibold">Total payable</TableCell>
          <TableCell className="text-xs">TTI {pct(r.tti_pct, 2)}</TableCell>
          {rates && <TableCell />}
          <TableCell className="pr-4 text-right text-base font-semibold"><Money value={r.total} /></TableCell>
        </TableRow>
      </TableFooter>
    </Table>
  )
}
