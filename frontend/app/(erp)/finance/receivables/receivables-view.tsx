"use client"

import { useMemo, useState } from "react"
import { BellRingIcon, PlusIcon } from "lucide-react"
import { useDB } from "@/lib/store"
import { DEMO_NOW } from "@/lib/clock"
import { useIndex, useScopedJobIds } from "@/lib/lookups"
import { ageingBucket, BUCKETS, outstanding } from "@/lib/kpi"
import { attachCertificate, recordReceipt } from "@/lib/finance"
import { fmtDate, labelize } from "@/lib/format"
import type { Invoice, MoneyReceipt } from "@/lib/types"
import { Guard, Can, useSession } from "@/components/erp/session"
import { PageHeader, Section, StatusBadge, Mono, Stat, Money, Bar, RowLink } from "@/components/erp/ui"
import { DataTable, opts, type Column } from "@/components/erp/data-table"
import { useRun } from "@/components/erp/actions"
import { Button } from "@/components/ui/button"
import { useZodForm, ZCheckGroup, ZForm, ZInput, ZSelect, ZSubmit } from "@/components/erp/rhf"
import { optText, pick, positive, text, z } from "@/lib/validation"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Table, TableBody, TableCell, TableFooter, TableHead, TableHeader, TableRow } from "@/components/ui/table"

const DAY = 86_400_000
const overdueDays = (i: Invoice) => (i.due_date ? Math.floor((DEMO_NOW.getTime() - new Date(i.due_date).getTime()) / DAY) : 0)
/** FR-FIN-006 automated ageing reminders: D+1, D+15, D+30 past due. */
const reminderStage = (d: number) => (d >= 30 ? "Final reminder · credit hold" : d >= 15 ? "2nd reminder sent" : d >= 1 ? "1st reminder sent" : d >= -3 ? "Pre-due notice" : null)

export function ReceivablesView() {
  return (
    <Guard cap="finance.ar.view" module="M7">
      <Receivables />
    </Guard>
  )
}

function Receivables() {
  const db = useDB()
  const ix = useIndex()
  const ids = useScopedJobIds()
  const { can } = useSession()
  const [open, setOpen] = useState<string | null>(null)
  const invs = useMemo(() => db.invoices.filter((i) => ids.has(i.job_id) && i.status === "FINALIZED"), [db.invoices, ids])
  const openInvs = invs.filter((i) => outstanding(i) > 0.5)
  const custIds = useMemo(() => new Set(invs.map((i) => i.customer_id)), [invs])
  const receipts = useMemo(() => db.money_receipts.filter((m) => custIds.has(m.customer_id)), [db.money_receipts, custIds])
  const ageing = [...custIds].map((c) => {
    const mine = openInvs.filter((i) => i.customer_id === c)
    const b = Object.fromEntries(BUCKETS.map((k) => [k, mine.filter((i) => ageingBucket(i) === k).reduce((s, i) => s + outstanding(i), 0)])) as Record<(typeof BUCKETS)[number], number>
    const total = mine.reduce((s, i) => s + outstanding(i), 0)
    return { c, b, total, party: ix.party.get(c) }
  }).filter((r) => r.total > 0).sort((a, b) => b.total - a.total)
  const total = ageing.reduce((s, r) => s + r.total, 0)
  const overdue = openInvs.filter((i) => overdueDays(i) > 0)
  const vdsPending = receipts.filter((m) => !m.vds_certificate && m.type !== "JOB_ADVANCE" && m.invoice_ids.some((id) => db.invoices.find((i) => i.id === id)?.vds_applicable))

  const invCols: Column<Invoice>[] = [
    { key: "no", header: "Invoice", cell: (r) => <RowLink href={`/finance/invoices/${r.id}`}>{r.inv_no}</RowLink>, value: (r) => r.inv_no },
    { key: "serial", header: "Mushak serial", cell: (r) => <Mono className="text-xs">{r.mushak_serial}</Mono>, value: (r) => r.mushak_serial },
    { key: "cust", header: "Customer", cell: (r) => <span className="block max-w-52 truncate">{ix.party.get(r.customer_id)?.name}</span>, value: (r) => ix.party.get(r.customer_id)?.name },
    { key: "due", header: "Due", cell: (r) => fmtDate(r.due_date), value: (r) => r.due_date },
    { key: "od", header: "Days past due", align: "right", cell: (r) => { const d = overdueDays(r); return d > 0 ? <span className={d >= 30 ? "font-medium text-red-700" : "text-amber-700"}>{d}</span> : <span className="text-muted-foreground">—</span> }, value: (r) => overdueDays(r) },
    { key: "bucket", header: "Ageing", cell: (r) => ageingBucket(r), value: (r) => BUCKETS.indexOf(ageingBucket(r)) },
    { key: "out", header: "Outstanding", align: "right", cell: (r) => <Money value={outstanding(r)} decimals={0} />, value: (r) => outstanding(r) },
    { key: "rem", header: "Reminder", cell: (r) => { const s = reminderStage(overdueDays(r)); return s ? <span className="inline-flex items-center gap-1 text-xs"><BellRingIcon className="size-3.5 text-muted-foreground" aria-hidden />{s}</span> : <span className="text-muted-foreground">—</span> }, value: (r) => reminderStage(overdueDays(r)) },
  ]
  const mrCols: Column<MoneyReceipt>[] = [
    { key: "mr", header: "Receipt", cell: (r) => <Mono className="font-medium">{r.mr_no}</Mono>, value: (r) => r.mr_no },
    { key: "cust", header: "Customer", cell: (r) => <span className="block max-w-52 truncate">{ix.party.get(r.customer_id)?.name}</span>, value: (r) => ix.party.get(r.customer_id)?.name },
    { key: "type", header: "Type", cell: (r) => (r.type === "JOB_ADVANCE" ? <StatusBadge value="JOB_ADVANCE" tone="sky" /> : "Invoice settlement"), value: (r) => r.type ?? "SETTLEMENT" },
    { key: "inv", header: "Against", cell: (r) => <span className="text-xs">{r.type === "JOB_ADVANCE" ? ix.job.get(r.job_id ?? "")?.job_no : r.invoice_ids.map((i) => ix.invoice.get(i)?.inv_no).join(", ")}</span> },
    { key: "method", header: "Method", cell: (r) => <span className="text-xs">{labelize(r.method)} · <Mono>{r.reference}</Mono></span>, value: (r) => r.method },
    { key: "at", header: "Received", cell: (r) => fmtDate(r.received_at), value: (r) => r.received_at },
    { key: "amt", header: "Amount", align: "right", cell: (r) => <Money value={r.amount_bdt} decimals={0} />, value: (r) => r.amount_bdt },
    { key: "vds", header: "VDS / TDS cert.", cell: (r) => <span className="text-xs">{r.vds_certificate ?? "—"} / {r.tds_certificate ?? "—"}</span>, value: (r) => r.vds_certificate },
  ]

  return (
    <>
      <PageHeader
        eyebrow="M7 · Finance"
        steps="Step 28"
        title="Receivables & receipts"
        description="Ageing per customer across the five SRS buckets, sequential money receipts allocated oldest-invoice-first, job advances auto-settled on finalization, and follow-up of the VDS (Mushak 6.6) and TDS certificates customers owe us (FR-FIN-006)."
        actions={
          <Can cap="finance.receipt.create">
            <Button size="sm" onClick={() => setOpen("")}><PlusIcon /> Record receipt</Button>
          </Can>
        }
      />
      <div className="mb-4 grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat label="Outstanding AR" value={<Money value={total} short />} hint={`${openInvs.length} open invoice(s)`} />
        <Stat label="Past due" value={<Money value={overdue.reduce((s, i) => s + outstanding(i), 0)} short />} tone={overdue.length ? "warning" : "default"} hint={`${overdue.length} invoice(s)`} />
        <Stat label="Collected (30 days)" value={<Money value={receipts.filter((m) => DEMO_NOW.getTime() - new Date(m.received_at).getTime() < 30 * DAY).reduce((s, m) => s + m.amount_bdt, 0)} short />} />
        <Stat label="VDS certificates owed" value={vdsPending.length} tone={vdsPending.length ? "warning" : "default"} hint="Mushak 6.6 from customers" />
      </div>
      <Section title="Ageing by customer" description="Days since invoice date · outstanding incl. VAT" contentClassName="px-0" className="mb-4">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead className="pl-4">Customer</TableHead>
              {BUCKETS.map((b) => <TableHead key={b} className="text-right">{b}</TableHead>)}
              <TableHead className="text-right">Total</TableHead>
              <TableHead className="w-44 pr-4">Credit limit used</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {ageing.map((r) => {
              const lim = r.party?.credit_limit_bdt ?? 0
              return (
                <TableRow key={r.c}>
                  <TableCell className="pl-4">
                    <RowLink href={`/crm/customers/${r.c}`}>{r.party?.name}</RowLink>
                    <span className="block text-xs text-muted-foreground">Terms {r.party?.payment_terms_days} d{r.party?.aging_stop_days ? ` · stop at ${r.party.aging_stop_days} d` : ""}</span>
                  </TableCell>
                  {BUCKETS.map((b, i) => (
                    <TableCell key={b} className={`text-right ${r.b[b] && i >= 2 ? "font-medium text-red-700" : ""}`}>{r.b[b] ? <Money value={r.b[b]} short /> : <span className="text-muted-foreground">—</span>}</TableCell>
                  ))}
                  <TableCell className="text-right font-medium"><Money value={r.total} short /></TableCell>
                  <TableCell className="pr-4">
                    {lim ? (
                      <div className="space-y-1">
                        <Bar value={r.total} max={lim} tone={r.total > lim ? "red" : r.total > lim * 0.8 ? "amber" : "blue"} />
                        <span className="text-xs text-muted-foreground">{Math.round((r.total / lim) * 100)}% of <Money value={lim} short /></span>
                      </div>
                    ) : (
                      <span className="text-xs text-muted-foreground">No limit set</span>
                    )}
                  </TableCell>
                </TableRow>
              )
            })}
          </TableBody>
          <TableFooter>
            <TableRow>
              <TableCell className="pl-4">Total</TableCell>
              {BUCKETS.map((b) => <TableCell key={b} className="text-right"><Money value={ageing.reduce((s, r) => s + r.b[b], 0)} short /></TableCell>)}
              <TableCell className="text-right"><Money value={total} short /></TableCell>
              <TableCell />
            </TableRow>
          </TableFooter>
        </Table>
      </Section>
      {vdsPending.length > 0 && (
        <Section title="VDS certificates to collect" description="Customer withheld VAT at source but hasn’t sent Mushak 6.6 yet" className="mb-4">
          <ul className="divide-y text-sm">
            {vdsPending.map((m) => <CertRow key={m.id} m={m} canEdit={can("finance.receipt.create")} name={ix.party.get(m.customer_id)?.name} />)}
          </ul>
        </Section>
      )}
      <h2 className="mt-6 mb-2 text-sm font-semibold">Open invoices</h2>
      <DataTable
        rows={openInvs}
        columns={invCols}
        rowKey={(r) => r.id}
        search={(r) => `${r.inv_no} ${r.mushak_serial} ${ix.party.get(r.customer_id)?.name}`}
        filters={[{ key: "b", label: "Ageing", options: BUCKETS.map((b) => ({ value: b, label: b })), get: (r) => ageingBucket(r) }]}
        exportName="ar-open-invoices"
      />
      <h2 className="mt-6 mb-2 text-sm font-semibold">Money receipts</h2>
      <DataTable
        rows={receipts}
        columns={mrCols}
        rowKey={(r) => r.id}
        search={(r) => `${r.mr_no} ${r.reference} ${ix.party.get(r.customer_id)?.name}`}
        filters={[{ key: "m", label: "Method", options: opts(receipts.map((r) => r.method), labelize), get: (r) => r.method }]}
        exportName="money-receipts"
      />
      <ReceiptDialog customerId={open} onClose={() => setOpen(null)} openInvs={openInvs} />
    </>
  )
}

const certSchema = z.object({ no: text("Certificate number", 3, 40) })

function CertRow({ m, canEdit, name }: { m: MoneyReceipt; canEdit: boolean; name?: string }) {
  const run = useRun()
  const form = useZodForm(certSchema, { no: "" })
  return (
    <li className="flex flex-wrap items-center gap-2 py-2">
      <Mono>{m.mr_no}</Mono>
      <span>{name}</span>
      <span className="text-xs text-muted-foreground">received {fmtDate(m.received_at)}</span>
      <span className="ml-auto"><Money value={m.amount_bdt} decimals={0} /></span>
      {canEdit && (
        <ZForm form={form} className="flex items-start gap-1.5" onSubmit={(v) => run((p) => attachCertificate(m.id, "vds", v.no, p), "VDS certificate recorded")}>
          <ZInput name="no" inputClassName="h-7 w-36 text-xs" placeholder="Mushak 6.6 no." aria-label="VDS certificate number" />
          <ZSubmit size="xs" variant="outline">Record</ZSubmit>
        </ZForm>
      )}
    </li>
  )
}

const METHODS = ["PAY_ORDER", "CHEQUE", "BEFTN", "RTGS", "NPSB"] as const

/** Receipt rules: at least one invoice, amount within what those invoices still owe. */
function receiptSchema(outstandingOf: (id: string) => number) {
  return z
    .object({
      customerId: pick("Customer"),
      invoiceIds: z.array(z.string()).min(1, "Tick at least one invoice"),
      amount: positive("Amount"),
      method: z.enum(METHODS),
      reference: text("Instrument reference", 3, 60),
      vds: optText("VDS certificate", 40),
      tds: optText("TDS certificate", 40),
    })
    .superRefine((v, ctx) => {
      const due = v.invoiceIds.reduce((s, id) => s + outstandingOf(id), 0)
      if (v.invoiceIds.length && v.amount > due + 0.5)
        ctx.addIssue({ code: "custom", path: ["amount"], message: `Selected invoices owe only ৳${(Math.round(due * 100) / 100).toLocaleString("en-IN")}` })
    })
}

function ReceiptDialog({ customerId, onClose, openInvs }: { customerId: string | null; onClose: () => void; openInvs: Invoice[] }) {
  return (
    <Dialog open={customerId !== null} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>Record money receipt</DialogTitle>
          <DialogDescription>Allocated to the selected invoices oldest first. A sequential MR number is issued.</DialogDescription>
        </DialogHeader>
        {customerId !== null && <ReceiptForm initialCustomer={customerId} onClose={onClose} openInvs={openInvs} />}
      </DialogContent>
    </Dialog>
  )
}

function ReceiptForm({ initialCustomer, onClose, openInvs }: { initialCustomer: string; onClose: () => void; openInvs: Invoice[] }) {
  const ix = useIndex()
  const run = useRun()
  const customers = [...new Set(openInvs.map((i) => i.customer_id))]
  const schema = useMemo(() => receiptSchema((id) => outstanding(openInvs.find((i) => i.id === id)!)), [openInvs])
  const form = useZodForm(schema, { customerId: initialCustomer || customers[0] || "", invoiceIds: [], amount: Number.NaN, method: "PAY_ORDER", reference: "", vds: "", tds: "" })
  const [c, sel] = form.watch(["customerId", "invoiceIds"]) as [string, string[]]
  const mine = openInvs.filter((i) => i.customer_id === c)
  const due = mine.filter((i) => sel.includes(i.id)).reduce((s, i) => s + outstanding(i), 0)
  return (
    <ZForm form={form} className="grid gap-4" onSubmit={async (v) => { if (await run((p) => recordReceipt(v, p), "Money receipt issued")) onClose() }}>
      <div className="grid grid-cols-2 gap-3">
        <ZSelect name="customerId" label="Customer" className="col-span-2" options={customers.map((id) => ({ value: id, label: ix.party.get(id)?.name ?? id }))} onValueChange={() => form.setValue("invoiceIds", [])} />
        <ZCheckGroup
          name="invoiceIds"
          className="col-span-2 rounded-lg border p-3"
          options={mine.map((i) => ({
            value: i.id,
            label: (
              <span className="flex flex-1 flex-wrap items-center gap-2">
                <Mono>{i.inv_no}</Mono>
                <span className="text-xs text-muted-foreground">{i.mushak_serial} · due {fmtDate(i.due_date)}</span>
                <span className="ml-auto"><Money value={outstanding(i)} decimals={0} /></span>
              </span>
            ),
          }))}
        />
        <div className="grid content-start gap-1">
          <ZInput name="amount" label="Amount (BDT)" type="number" min={0} step="0.01" inputMode="decimal" />
          {sel.length > 0 && (
            <button type="button" className="justify-self-start text-xs text-primary underline" onClick={() => form.setValue("amount", Math.round(due * 100) / 100, { shouldValidate: true })}>
              Use selected outstanding ৳{due.toLocaleString("en-IN")}
            </button>
          )}
        </div>
        <ZSelect name="method" label="Method" options={METHODS.map((m) => ({ value: m, label: labelize(m) }))} />
        <ZInput name="reference" label="Instrument reference" className="col-span-2" placeholder="Pay order / cheque / transfer no." />
        <ZInput name="vds" label="VDS certificate (Mushak 6.6)" hint="Leave blank if not yet received" />
        <ZInput name="tds" label="TDS certificate" />
      </div>
      <DialogFooter>
        <Button type="button" variant="outline" onClick={onClose}>Cancel</Button>
        <ZSubmit>Issue receipt</ZSubmit>
      </DialogFooter>
    </ZForm>
  )
}
