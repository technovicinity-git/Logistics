"use client"

import Link from "next/link"
import { useDB } from "@/lib/store"
import { useIndex } from "@/lib/lookups"
import { jobMargin, outstanding } from "@/lib/kpi"
import { closingChecks } from "@/lib/closing"
import { BUCKET_LABEL } from "@/lib/finance"
import { fmtDate, labelize, pct } from "@/lib/format"
import type { Job } from "@/lib/types"
import { CheckCircle2Icon, XCircleIcon, MinusCircleIcon } from "lucide-react"
import { Section, Mono, StatusBadge, Money, Masked, Stat } from "../ui"
import { useSession } from "../session"
import { Button } from "@/components/ui/button"
import { Table, TableBody, TableCell, TableFooter, TableHead, TableHeader, TableRow } from "@/components/ui/table"

export function JobFinance({ job }: { job: Job }) {
  const db = useDB()
  const ix = useIndex()
  const { margin, can } = useSession()
  const jc = db.job_costs.find((c) => c.job_id === job.id)
  const invoices = db.invoices.filter((i) => i.job_id === job.id)
  const bills = db.vendor_bills.filter((b) => b.job_id === job.id)
  const m = jobMargin(db, job)
  const checks = closingChecks(db, job).filter((c) => c.applies)
  const seesEst = margin || can("finance.job_cost.view_estimate")
  const est = jc?.lines.reduce((s, l) => s + l.estimated_bdt, 0) ?? 0
  const act = jc?.lines.reduce((s, l) => s + l.actual_bdt, 0) ?? 0

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat label="Estimated cost" value={seesEst ? <Money value={est} short /> : <Masked />} />
        <Stat label="Actual cost" value={seesEst ? <Money value={act} short /> : <Masked />} tone={act > est * 1.05 ? "warning" : "default"} />
        <Stat label="Margin (est. → actual)" value={margin ? `${pct(m.estPct)} → ${pct(m.actualPct)}` : <Masked />} />
        <Stat label="Outstanding AR" value={<Money value={invoices.reduce((s, i) => s + outstanding(i), 0)} short />} />
      </div>
      <div className="grid gap-4 lg:grid-cols-3">
        <Section title="Job costing" description="Step 29 · actuals against the frozen baseline" className="lg:col-span-2" contentClassName="px-0" action={<Button size="sm" variant="outline" nativeButton={false} render={<Link href={`/finance/job-costing/${job.id}`} />}>Open</Button>}>
          {jc ? (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="pl-4">Bucket</TableHead>
                  <TableHead className="text-right">Estimate</TableHead>
                  <TableHead className="text-right">Actual</TableHead>
                  <TableHead className="text-right">Variance</TableHead>
                  <TableHead className="pr-4">Status</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {jc.lines.filter((l) => l.estimated_bdt || l.actual_bdt).map((l) => {
                  const v = l.actual_bdt - l.estimated_bdt
                  return (
                    <TableRow key={l.category}>
                      <TableCell className="pl-4">{BUCKET_LABEL[l.category] ?? labelize(l.category)}</TableCell>
                      <TableCell className="text-right">{seesEst ? <Money value={l.estimated_bdt} /> : <Masked />}</TableCell>
                      <TableCell className="text-right">{seesEst ? <Money value={l.actual_bdt} /> : <Masked />}</TableCell>
                      <TableCell className={v > 0 && l.actual_bdt ? "text-right text-red-700" : "text-right"}>{!seesEst ? <Masked /> : l.actual_bdt ? <Money value={v} /> : <span className="text-muted-foreground">—</span>}</TableCell>
                      <TableCell className="pr-4"><StatusBadge value={l.status} /></TableCell>
                    </TableRow>
                  )
                })}
              </TableBody>
              <TableFooter>
                <TableRow>
                  <TableCell className="pl-4">Total</TableCell>
                  <TableCell className="text-right">{seesEst ? <Money value={est} /> : <Masked />}</TableCell>
                  <TableCell className="text-right">{seesEst ? <Money value={act} /> : <Masked />}</TableCell>
                  <TableCell className="text-right">{!seesEst ? <Masked /> : act ? <Money value={act - est} /> : "—"}</TableCell>
                  <TableCell />
                </TableRow>
              </TableFooter>
            </Table>
          ) : (
            <p className="px-4 text-sm text-muted-foreground">No cost record.</p>
          )}
        </Section>
        <Section title="Closing gate" description="FR-FIN-009 · all must pass" action={<Button size="sm" variant="outline" nativeButton={false} render={<Link href={`/finance/closing?job=${job.id}`} />}>Closing</Button>}>
          <ul className="space-y-1.5 text-sm">
            {checks.map((c) => (
              <li key={c.key} className="flex items-start gap-2">
                {c.ok ? <CheckCircle2Icon className="mt-0.5 size-4 shrink-0 text-emerald-600" aria-label="Pass" /> : job.status === "CLOSED" ? <MinusCircleIcon className="mt-0.5 size-4 shrink-0 text-muted-foreground" /> : <XCircleIcon className="mt-0.5 size-4 shrink-0 text-red-600" aria-label="Fail" />}
                <span>
                  {c.label}
                  <span className="block text-xs text-muted-foreground">{c.detail}</span>
                </span>
              </li>
            ))}
          </ul>
        </Section>
      </div>
      <Section title="Invoices" description="Mushak 6.3 split invoices" contentClassName="px-0">
        {invoices.length ? (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="pl-4">Invoice</TableHead>
                <TableHead>Mushak serial</TableHead>
                <TableHead>Issued</TableHead>
                <TableHead className="text-right">Section A</TableHead>
                <TableHead className="text-right">Section B + VAT</TableHead>
                <TableHead className="text-right">Grand total</TableHead>
                <TableHead className="text-right">Outstanding</TableHead>
                <TableHead className="pr-4">Status</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {invoices.map((i) => (
                <TableRow key={i.id}>
                  <TableCell className="pl-4"><Link href={`/finance/invoices/${i.id}`} className="font-medium text-primary hover:underline">{i.inv_no}</Link></TableCell>
                  <TableCell><Mono className="text-xs">{i.mushak_serial ?? "—"}</Mono></TableCell>
                  <TableCell>{fmtDate(i.issued_at)}</TableCell>
                  <TableCell className="text-right"><Money value={i.totals.reimbursable} /></TableCell>
                  <TableCell className="text-right"><Money value={i.totals.service + i.totals.vat} /></TableCell>
                  <TableCell className="text-right font-medium"><Money value={i.totals.grand} /></TableCell>
                  <TableCell className="text-right"><Money value={outstanding(i)} /></TableCell>
                  <TableCell className="pr-4"><StatusBadge value={i.status} /></TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        ) : (
          <p className="px-4 text-sm text-muted-foreground">Not invoiced yet.</p>
        )}
      </Section>
      {bills.length > 0 && (
        <Section title="Vendor bills" description="3-way match: rate card ↔ execution ↔ bill">
          <ul className="divide-y text-sm">
            {bills.map((b) => (
              <li key={b.id} className="flex flex-wrap items-center gap-3 py-2">
                <Mono>{b.bill_no}</Mono>
                <span>{ix.party.get(b.vendor_id)?.name}</span>
                <span className="text-xs text-muted-foreground">{b.description}</span>
                <span className="ml-auto"><Money value={b.net_payable_bdt} /></span>
                <StatusBadge value={b.status} />
              </li>
            ))}
          </ul>
        </Section>
      )}
    </div>
  )
}
