"use client"

import { useMemo } from "react"
import { CheckCircle2Icon, XCircleIcon } from "lucide-react"
import { useDB } from "@/lib/store"
import { useIndex, useScopedJobIds } from "@/lib/lookups"
import { ACCOUNTS, balanced, journals, type Journal } from "@/lib/finance"
import { fmtDate } from "@/lib/format"
import { Guard } from "@/components/erp/session"
import { PageHeader, Section, Mono, Stat, Money } from "@/components/erp/ui"
import { DataTable, opts, type Column } from "@/components/erp/data-table"
import { Table, TableBody, TableCell, TableFooter, TableHead, TableHeader, TableRow } from "@/components/ui/table"

export function LedgerView() {
  return (
    <Guard cap={["finance.ar.view", "finance.ap.view"]} module="M7">
      <Ledger />
    </Guard>
  )
}

function Ledger() {
  const db = useDB()
  const ix = useIndex()
  const ids = useScopedJobIds()
  const rows = useMemo(() => journals(db).filter((j) => !j.job_id || ids.has(j.job_id)), [db, ids])
  const tb = Object.keys(ACCOUNTS).map((a) => {
    const ls = rows.flatMap((j) => j.lines.filter((l) => l.account === a))
    const dr = ls.reduce((s, l) => s + l.debit, 0)
    const cr = ls.reduce((s, l) => s + l.credit, 0)
    return { a, dr, cr }
  })
  const totDr = tb.reduce((s, r) => s + r.dr, 0)
  const totCr = tb.reduce((s, r) => s + r.cr, 0)
  const unbalanced = rows.filter((j) => !balanced(j)).length
  const columns: Column<Journal>[] = [
    { key: "at", header: "Date", cell: (r) => fmtDate(r.at), value: (r) => r.at },
    { key: "src", header: "Source", cell: (r) => r.source, value: (r) => r.source },
    { key: "ref", header: "Reference", cell: (r) => <Mono className="text-xs">{r.ref}</Mono>, value: (r) => r.ref },
    { key: "job", header: "Job · party", cell: (r) => <span className="text-xs"><Mono>{ix.job.get(r.job_id ?? "")?.job_no ?? "—"}</Mono><span className="block max-w-48 truncate text-muted-foreground">{ix.party.get(r.party_id ?? "")?.name}</span></span>, value: (r) => ix.job.get(r.job_id ?? "")?.job_no },
    {
      key: "lines",
      header: "Lines (Dr / Cr)",
      cell: (r) => (
        <ul className="text-xs">
          {r.lines.map((l, i) => (
            <li key={i} className={`max-w-64 truncate ${l.credit ? "pl-4" : ""}`}>
              {l.account} {ACCOUNTS[l.account]} · <Money value={l.debit || l.credit} decimals={0} /> {l.debit ? "Dr" : "Cr"}
            </li>
          ))}
        </ul>
      ),
      noExport: true,
    },
    { key: "amt", header: "Amount", align: "right", cell: (r) => <Money value={r.lines.reduce((s, l) => s + l.debit, 0)} decimals={0} />, value: (r) => r.lines.reduce((s, l) => s + l.debit, 0) },
    { key: "ok", header: "Balanced", cell: (r) => (balanced(r) ? <CheckCircle2Icon className="size-4 text-emerald-600" aria-label="Balanced" /> : <XCircleIcon className="size-4 text-red-600" aria-label="Unbalanced" />), value: (r) => String(balanced(r)) },
  ]

  return (
    <>
      <PageHeader
        eyebrow="M7 · Finance"
        steps="Steps 26–30"
        title="General ledger"
        description="Every financial event posts a double-entry journal tagged by job, branch and party: duty disbursements, sales invoices, credit/debit notes, receipts, vendor bills and payment vouchers. SUM(debit) must equal SUM(credit) for every entry (FR-FIN-008)."
      />
      <div className="mb-4 grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat label="Journal entries" value={rows.length} />
        <Stat label="Total debits" value={<Money value={totDr} short />} />
        <Stat label="Total credits" value={<Money value={totCr} short />} />
        <Stat label="Unbalanced entries" value={unbalanced} tone={unbalanced ? "critical" : "good"} />
      </div>
      <div className="grid gap-4 xl:grid-cols-3">
        <div className="xl:col-span-2">
          <DataTable rows={rows} columns={columns} rowKey={(r) => r.id} search={(r) => `${r.ref} ${r.narration} ${ix.job.get(r.job_id ?? "")?.job_no ?? ""}`} filters={[{ key: "s", label: "Source", options: opts(rows.map((r) => r.source)), get: (r) => r.source }]} exportName="journal" pageSize={15} />
        </div>
        <Section title="Trial balance" contentClassName="px-0">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="pl-4">Account</TableHead>
                <TableHead className="text-right">Debit</TableHead>
                <TableHead className="pr-4 text-right">Credit</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {tb.filter((r) => r.dr || r.cr).map((r) => (
                <TableRow key={r.a}>
                  <TableCell className="pl-4 text-xs"><Mono>{r.a}</Mono> {ACCOUNTS[r.a]}</TableCell>
                  <TableCell className="text-right"><Money value={r.dr} short /></TableCell>
                  <TableCell className="pr-4 text-right"><Money value={r.cr} short /></TableCell>
                </TableRow>
              ))}
            </TableBody>
            <TableFooter>
              <TableRow>
                <TableCell className="pl-4">Total</TableCell>
                <TableCell className="text-right"><Money value={totDr} short /></TableCell>
                <TableCell className="pr-4 text-right"><Money value={totCr} short /></TableCell>
              </TableRow>
            </TableFooter>
          </Table>
        </Section>
      </div>
    </>
  )
}
