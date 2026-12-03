"use client"

import Link from "next/link"
import { useState } from "react"
import { ArrowLeftIcon, CheckIcon, PlusIcon, PencilIcon } from "lucide-react"
import { useDB } from "@/lib/store"
import { useIndex, useScopedJobIds } from "@/lib/lookups"
import { jobMargin } from "@/lib/kpi"
import { BUCKET_LABEL, correctActualCost, isOverrun, recordActualCost, TOLERANCE } from "@/lib/finance"
import { approveOverrun } from "@/lib/workflow"
import { labelize, pct } from "@/lib/format"
import type { JobCostLine } from "@/lib/types"
import { Guard, useSession } from "@/components/erp/session"
import { PageHeader, Section, StatusBadge, Mono, Money, Masked, EmptyState, Stat, Callout, Bar } from "@/components/erp/ui"
import { WithParams } from "@/components/erp/params"
import { useRun } from "@/components/erp/actions"
import { Button } from "@/components/ui/button"
import { useZodForm, ZForm, ZInput, ZSubmit } from "@/components/erp/rhf"
import { money, positive, text, z } from "@/lib/validation"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Table, TableBody, TableCell, TableFooter, TableHead, TableHeader, TableRow } from "@/components/ui/table"

export function JobCostDetail({ params }: { params: Promise<{ jobId: string }> }) {
  return (
    <Guard cap="finance.job_cost.view" module="M7">
      <WithParams params={params}>{({ jobId }) => <Detail id={jobId} />}</WithParams>
    </Guard>
  )
}

function Detail({ id }: { id: string }) {
  const db = useDB()
  const ix = useIndex()
  const ids = useScopedJobIds()
  const run = useRun()
  const { margin, can } = useSession()
  const [accrue, setAccrue] = useState<JobCostLine | null>(null)
  const [correct, setCorrect] = useState<JobCostLine | null>(null)
  const job = db.jobs.find((j) => j.id === id)
  const jc = db.job_costs.find((c) => c.job_id === id)
  if (!job || !ids.has(id) || !jc) return <EmptyState title="Job not found">It doesn’t exist or is outside your branch scope.</EmptyState>
  const cs = db.cost_sheets.find((c) => c.id === job.cost_sheet_id)
  const m = jobMargin(db, job)
  const est = jc.lines.reduce((s, l) => s + l.estimated_bdt, 0)
  const act = jc.lines.reduce((s, l) => s + l.actual_bdt, 0)
  const bills = db.vendor_bills.filter((b) => b.job_id === id)
  const invoices = db.invoices.filter((i) => i.job_id === id)
  const pending = jc.lines.filter((l) => l.status === "OVERRUN_PENDING_APPROVAL")
  const locked = job.status === "CLOSED"

  return (
    <>
      <Button size="sm" variant="ghost" className="mb-2 -ml-2" nativeButton={false} render={<Link href="/finance/job-costing" />}>
        <ArrowLeftIcon /> Job costing
      </Button>
      <PageHeader
        eyebrow="M7 · Finance"
        steps="Step 26"
        title={<Mono className="text-xl">{job.job_no}</Mono>}
        description={<>{ix.party.get(job.customer_id)?.name} · {job.commodity} · baseline <Link className="text-primary hover:underline" href={`/crm/cost-sheets/${cs?.id}`}>{cs?.cs_no}</Link> (frozen)</>}
        actions={<Button size="sm" variant="outline" nativeButton={false} render={<Link href={`/jobs/${job.id}?tab=finance`} />}>Open job</Button>}
      />
      {locked && <Callout tone="info" title="Financially locked">This job is closed; no further accruals can be posted.</Callout>}
      {pending.length > 0 && (
        <Callout tone="warning" title={`${pending.length} line(s) over tolerance`}>
          Vendor settlement and closing are held until a Branch Manager or the Finance Controller approves the overrun (FR-FIN-002).
        </Callout>
      )}
      <div className="my-4 grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat label="Estimated cost" value={<Money value={est} short />} />
        <Stat label="Actual to date" value={<Money value={act} short />} hint={est ? `${pct((act / est) * 100, 0)} of estimate` : undefined} />
        <Stat label="Variance" value={act ? <Money value={act - est} short /> : "—"} tone={act > est ? "warning" : "default"} />
        <Stat label="Service margin est. → actual" value={margin ? `${pct(m.estPct)} → ${pct(m.actualPct)}` : <Masked />} />
      </div>
      <Section title="Cost buckets" description={`Tolerance ${TOLERANCE.pct} % or ৳${TOLERANCE.bdt.toLocaleString("en-IN")} per line`} contentClassName="px-0">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead className="pl-4">Bucket</TableHead>
              <TableHead className="text-right">Estimate</TableHead>
              <TableHead className="text-right">Actual</TableHead>
              <TableHead className="w-40">Burn</TableHead>
              <TableHead className="text-right">Variance</TableHead>
              <TableHead>Status</TableHead>
              <TableHead className="pr-4 text-right">Action</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {jc.lines.map((l) => {
              const v = l.actual_bdt - l.estimated_bdt
              const over = isOverrun(l.category, l.estimated_bdt, l.actual_bdt)
              return (
                <TableRow key={l.category}>
                  <TableCell className="pl-4">{BUCKET_LABEL[l.category] ?? labelize(l.category)}</TableCell>
                  <TableCell className="text-right"><Money value={l.estimated_bdt} /></TableCell>
                  <TableCell className="text-right">{l.actual_bdt ? <Money value={l.actual_bdt} /> : <span className="text-muted-foreground">—</span>}</TableCell>
                  <TableCell>{l.estimated_bdt ? <Bar value={l.actual_bdt} max={l.estimated_bdt} tone={over ? "red" : "blue"} /> : null}</TableCell>
                  <TableCell className={over ? "text-right font-medium text-red-700" : "text-right"}>{l.actual_bdt ? <Money value={v} /> : "—"}</TableCell>
                  <TableCell>{!l.estimated_bdt && !l.actual_bdt ? <span className="text-xs text-muted-foreground">Not budgeted</span> : <StatusBadge value={l.status === "APPROVED" ? "APPROVED_OVERRUN" : l.status} tone={l.status === "APPROVED" ? "green" : undefined} />}</TableCell>
                  <TableCell className="pr-4 text-right">
                    <span className="inline-flex gap-1.5">
                      {l.status === "OVERRUN_PENDING_APPROVAL" && can("finance.overrun.approve") && (
                        <Button size="xs" onClick={() => run((p) => approveOverrun(job.id, l.category, p), "Overrun approved")}>
                          <CheckIcon /> Approve
                        </Button>
                      )}
                      {!locked && (can("finance.vendor_bill.prepare") || can("finance.invoice.create")) && (
                        <Button size="xs" variant="outline" onClick={() => setAccrue(l)}>
                          <PlusIcon /> Accrue
                        </Button>
                      )}
                      {!locked && l.actual_bdt > 0 && (can("finance.vendor_bill.prepare") || can("finance.invoice.create")) && (
                        <Button size="xs" variant="ghost" onClick={() => setCorrect(l)}>
                          <PencilIcon /> Correct
                        </Button>
                      )}
                    </span>
                  </TableCell>
                </TableRow>
              )
            })}
          </TableBody>
          <TableFooter>
            <TableRow>
              <TableCell className="pl-4">Total</TableCell>
              <TableCell className="text-right"><Money value={est} /></TableCell>
              <TableCell className="text-right"><Money value={act} /></TableCell>
              <TableCell />
              <TableCell className="text-right">{act ? <Money value={act - est} /> : "—"}</TableCell>
              <TableCell colSpan={2} />
            </TableRow>
          </TableFooter>
        </Table>
      </Section>
      <div className="mt-4 grid gap-4 lg:grid-cols-2">
        <Section title="Frozen baseline" description={`${cs?.cs_no} · buy vs sell per line`} contentClassName="px-0">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="pl-4">Line</TableHead>
                <TableHead className="text-right">Buy</TableHead>
                <TableHead className="pr-4 text-right">Sell</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {cs?.lines.map((l) => (
                <TableRow key={l.id}>
                  <TableCell className="pl-4">
                    {l.description}
                    <span className="block text-xs text-muted-foreground">{l.is_reimbursable ? "Section A · reimbursable at actuals" : `Section B · ${l.service_code ?? "service"}`}</span>
                  </TableCell>
                  <TableCell className="text-right"><Money value={l.buy_bdt} sensitive={!l.is_reimbursable} /></TableCell>
                  <TableCell className="pr-4 text-right"><Money value={l.sell_bdt} /></TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </Section>
        <div className="space-y-4">
          <Section title="Vendor bills" description="Accrued via 3-way match (Step 29)" action={<Button size="sm" variant="outline" nativeButton={false} render={<Link href="/finance/payables" />}>Payables</Button>}>
            {bills.length ? (
              <ul className="divide-y text-sm">
                {bills.map((b) => (
                  <li key={b.id} className="flex flex-wrap items-center gap-2 py-2">
                    <Mono>{b.bill_no}</Mono>
                    <span className="truncate">{ix.party.get(b.vendor_id)?.name}</span>
                    <span className="ml-auto"><Money value={b.amount_bdt} decimals={0} /></span>
                    <StatusBadge value={b.status} />
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-sm text-muted-foreground">No vendor bills yet.</p>
            )}
          </Section>
          <Section title="Revenue" description="Invoices raised (Step 27)">
            {invoices.length ? (
              <ul className="divide-y text-sm">
                {invoices.map((i) => (
                  <li key={i.id} className="flex items-center gap-2 py-2">
                    <Link className="font-medium text-primary hover:underline" href={`/finance/invoices/${i.id}`}>{i.inv_no}</Link>
                    <Mono className="text-xs text-muted-foreground">{i.mushak_serial ?? "draft"}</Mono>
                    <span className="ml-auto text-xs text-muted-foreground">service</span>
                    <Money value={i.totals.service} decimals={0} />
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-sm text-muted-foreground">Not invoiced yet.</p>
            )}
          </Section>
        </div>
      </div>
      <AccrueDialog jobId={job.id} line={accrue} onClose={() => setAccrue(null)} />
      <CorrectDialog jobId={job.id} line={correct} onClose={() => setCorrect(null)} />
    </>
  )
}

const accrueSchema = z.object({
  amount: positive("Amount"),
  ref: text("Reference", 3, 60),
})

function AccrueDialog({ jobId, line, onClose }: { jobId: string; line: JobCostLine | null; onClose: () => void }) {
  return (
    <Dialog open={!!line} onOpenChange={(o) => !o && onClose()}>
      <DialogContent>{line && <AccrueForm key={line.category} jobId={jobId} line={line} onClose={onClose} />}</DialogContent>
    </Dialog>
  )
}

function AccrueForm({ jobId, line, onClose }: { jobId: string; line: JobCostLine; onClose: () => void }) {
  const run = useRun()
  const form = useZodForm(accrueSchema, { amount: Number.NaN, ref: "" })
  const n = form.watch("amount")
  const after = line.actual_bdt + (Number.isFinite(n) && n > 0 ? n : 0)
  const flag = isOverrun(line.category, line.estimated_bdt, after) && line.status !== "APPROVED"
  return (
    <>
      <DialogHeader>
        <DialogTitle>Accrue actual cost — {BUCKET_LABEL[line.category] ?? labelize(line.category)}</DialogTitle>
        <DialogDescription>Posts against the job’s live cost sheet. Estimate ৳{line.estimated_bdt.toLocaleString("en-IN")}, actual so far ৳{line.actual_bdt.toLocaleString("en-IN")}.</DialogDescription>
      </DialogHeader>
      <ZForm
        form={form}
        className="grid gap-3"
        onSubmit={async (v) => {
          if (await run((p) => {
            const r = recordActualCost(jobId, line.category, v.amount, v.ref, p)
            return r && r.status === 202 ? null : r
          }, flag ? "Accrued — overrun sent for approval" : "Cost accrued")) onClose()
        }}
      >
        <ZInput name="amount" label="Amount (BDT)" type="number" min={0} step="any" inputMode="decimal" inputClassName="tabular" autoFocus />
        <ZInput name="ref" label="Bill / voucher / challan reference" placeholder="e.g. CPA-BILL-88213" inputClassName="font-mono" />
        {flag && <Callout tone="warning" title="Will exceed tolerance">The line will move to Overrun — approval and hold vendor settlement.</Callout>}
        <DialogFooter>
          <Button type="button" variant="outline" onClick={onClose}>Cancel</Button>
          <ZSubmit>Post accrual</ZSubmit>
        </DialogFooter>
      </ZForm>
    </>
  )
}

function CorrectDialog({ jobId, line, onClose }: { jobId: string; line: JobCostLine | null; onClose: () => void }) {
  return (
    <Dialog open={!!line} onOpenChange={(o) => !o && onClose()}>
      <DialogContent>{line && <CorrectForm key={line.category} jobId={jobId} line={line} onClose={onClose} />}</DialogContent>
    </Dialog>
  )
}

/** Fix an amount accrued by mistake: enter what the actual should be; the change and reason go to the audit trail. */
function CorrectForm({ jobId, line, onClose }: { jobId: string; line: JobCostLine; onClose: () => void }) {
  const run = useRun()
  const schema = z
    .object({ actual: money("Correct actual"), reason: text("Reason", 10, 300) })
    .refine((v) => Math.round(v.actual * 100) !== Math.round(line.actual_bdt * 100), { path: ["actual"], message: "That’s the current amount — enter the corrected figure" })
  const form = useZodForm(schema, { actual: line.actual_bdt, reason: "" }, "onChange")
  const v = form.watch("actual")
  const diff = Number.isFinite(v) ? v - line.actual_bdt : 0
  const flag = Number.isFinite(v) && isOverrun(line.category, line.estimated_bdt, v) && line.status !== "APPROVED"
  return (
    <>
      <DialogHeader>
        <DialogTitle>Correct actual cost — {BUCKET_LABEL[line.category] ?? labelize(line.category)}</DialogTitle>
        <DialogDescription>Use this when an amount was accrued by mistake. Enter what the actual should be. The old and new amounts and your reason are kept in the audit trail.</DialogDescription>
      </DialogHeader>
      <ZForm
        form={form}
        className="grid gap-3"
        onSubmit={async (x) => {
          if (await run((p) => {
            const r = correctActualCost(jobId, line.category, x.actual, x.reason, p)
            return r && r.status === 202 ? null : r
          }, "Actual cost corrected")) onClose()
        }}
      >
        <div className="grid grid-cols-2 gap-3 text-sm">
          <div><span className="text-xs text-muted-foreground">Estimate</span><div className="tabular">৳{line.estimated_bdt.toLocaleString("en-IN")}</div></div>
          <div><span className="text-xs text-muted-foreground">Current actual</span><div className="tabular">৳{line.actual_bdt.toLocaleString("en-IN")}</div></div>
        </div>
        <ZInput name="actual" label="Correct actual (BDT)" type="number" min={0} step="any" inputMode="decimal" inputClassName="tabular" autoFocus hint={diff ? `${diff < 0 ? "Reduces" : "Adds"} ৳${Math.abs(diff).toLocaleString("en-IN")}` : undefined} />
        <ZInput name="reason" label="Reason" placeholder="e.g. Freight accrued twice for bill BOL-LC-4557" />
        {flag && <Callout tone="warning" title="Still above tolerance">The line will stay in Overrun and needs approval.</Callout>}
        <DialogFooter>
          <Button type="button" variant="outline" onClick={onClose}>Cancel</Button>
          <ZSubmit>Save correction</ZSubmit>
        </DialogFooter>
      </ZForm>
    </>
  )
}
