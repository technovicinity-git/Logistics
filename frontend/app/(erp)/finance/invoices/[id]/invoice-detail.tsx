"use client"

import { companyOf } from "@/lib/settings"

import Link from "next/link"
import { useState } from "react"
import { ArrowLeftIcon, CheckCircle2Icon, CheckIcon, FileMinus2Icon, LockIcon, PrinterIcon, StampIcon, XCircleIcon, XIcon } from "lucide-react"
import { useDB } from "@/lib/store"
import { reference } from "@/lib/seed"
import { useIndex, useScopedJobIds } from "@/lib/lookups"
import { outstanding } from "@/lib/kpi"
import { bn, journals, ACCOUNTS, requestNote, rejectNote, setReceiptRef } from "@/lib/finance"
import { approveCreditNote, finalizeInvoice, nextMushakSerial } from "@/lib/workflow"
import { fmtDate, fmtDateTime, fmtTime } from "@/lib/format"
import { Guard, Can, useSession } from "@/components/erp/session"
import { PageHeader, Section, StatusBadge, Mono, Money, EmptyState, Callout, KV } from "@/components/erp/ui"
import { WithParams } from "@/components/erp/params"
import { useRun } from "@/components/erp/actions"
import { Button } from "@/components/ui/button"
import { useZodForm, ZForm, ZInput, ZSelect, ZSubmit, ZTextarea } from "@/components/erp/rhf"
import { positive, text, z } from "@/lib/validation"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"

export function InvoiceDetail({ params }: { params: Promise<{ id: string }> }) {
  return (
    <Guard cap="finance.invoice.view" module="M7">
      <WithParams params={params}>{({ id }) => <Inv id={id} />}</WithParams>
    </Guard>
  )
}

/** Bilingual label: Bangla as printed on the NBR form, English beneath. */
function BL({ bnText, en }: { bnText: string; en: string }) {
  return (
    <span className="block leading-tight">
      <span lang="bn" className="font-medium">{bnText}</span>
      <span className="block text-[10.5px] text-muted-foreground">{en}</span>
    </span>
  )
}

function Inv({ id }: { id: string }) {
  const db = useDB()
  const ix = useIndex()
  const ids = useScopedJobIds()
  const run = useRun()
  const { can, ownWork } = useSession()
  const [noteOpen, setNoteOpen] = useState(false)
  const inv = db.invoices.find((i) => i.id === id)
  if (!inv || !ids.has(inv.job_id)) return <EmptyState title="Invoice not found">It doesn’t exist or is outside your branch scope.</EmptyState>
  const job = ix.job.get(inv.job_id)!
  const cust = ix.party.get(inv.customer_id)
  const branch = reference.branches.find((b) => b.id === inv.branch_id)
  const draft = inv.status === "DRAFT"
  const notes = db.credit_notes.filter((c) => c.invoice_id === id)
  const receipts = db.money_receipts.filter((m) => m.invoice_ids.includes(id) || (m.type === "JOB_ADVANCE" && m.job_id === inv.job_id))
  const posting = journals(db).filter((j) => j.id === `inv-${inv.id}`)[0]
  const isMaker = ownWork(inv.created_by)
  const checks = [
    { ok: inv.totals.grand <= 25000 || !!inv.buyer_bin, label: "Buyer BIN present (supply > Tk 25,000)", detail: inv.buyer_bin || "missing" },
    { ok: inv.section_a.every((l) => !!l.receipt_ref), label: "Every Section A line linked to a verified receipt", detail: `${inv.section_a.filter((l) => l.receipt_ref).length}/${inv.section_a.length} linked` },
    { ok: inv.section_b.every((l) => !!l.service_code), label: "Service codes effective on supply date", detail: inv.section_b.map((l) => l.service_code).join(", ") },
    { ok: !isMaker || !draft, label: "Finalizer differs from the drafter (SOD-05)", detail: `Drafted by ${ix.user.get(inv.created_by)?.name}` },
  ]
  const serialPreview = draft ? nextMushakSerial(db, inv.branch_id) : inv.mushak_serial
  const adj = inv.adjust_bdt ?? 0

  return (
    <>
      <Link href="/finance/invoices" className="no-print mb-2 inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
        <ArrowLeftIcon className="size-4" /> Invoices
      </Link>
      <PageHeader
        eyebrow="M7 · Finance"
        steps="Step 27"
        title={
          <span className="flex flex-wrap items-center gap-2">
            <Mono className="text-xl">{inv.inv_no}</Mono>
            <StatusBadge value={inv.status} />
            {!draft && <span className="inline-flex items-center gap-1 text-xs font-normal text-muted-foreground"><LockIcon className="size-3" /> Immutable · PDF/A archived</span>}
          </span>
        }
        description={<>{cust?.name} · <Link className="text-primary hover:underline" href={`/jobs/${job.id}?tab=finance`}>{job.job_no}</Link></>}
        actions={
          <div className="no-print flex flex-wrap gap-2">
            <Button variant="outline" size="sm" onClick={() => window.print()}><PrinterIcon /> Print</Button>
            {!draft && (
              <Can cap="finance.invoice.create">
                <Button variant="outline" size="sm" onClick={() => setNoteOpen(true)}><FileMinus2Icon /> Credit / debit note</Button>
              </Can>
            )}
            {draft && (
              <Can cap="finance.invoice.finalize" fallback={<span className="self-center text-xs text-muted-foreground">Finance Controller finalizes</span>}>
                <Button size="sm" onClick={() => run((p) => finalizeInvoice(inv.id, p), "Invoice finalized — Mushak serial allocated")}><StampIcon /> Finalize &amp; allocate serial</Button>
              </Can>
            )}
          </div>
        }
      />
      {inv.note && <div className="no-print mb-4"><Callout tone="info" title="Advance settled">{inv.note}</Callout></div>}
      <div className="grid gap-4 xl:grid-cols-3">
        <article className="rounded-xl border bg-card p-5 text-sm shadow-sm xl:col-span-2 print:border-0 print:shadow-none" aria-label="Mushak 6.3 tax invoice">
          <header className="border-b pb-3 text-center">
            <div className="flex items-start justify-between text-xs text-muted-foreground">
              <span>{draft && <span className="rounded bg-amber-100 px-1.5 py-0.5 font-medium text-amber-800">DRAFT — not a tax invoice</span>}</span>
              <span lang="bn" className="font-semibold text-foreground">মূসক-৬.৩</span>
            </div>
            <div className="text-xs text-muted-foreground" lang="bn">গণপ্রজাতন্ত্রী বাংলাদেশ সরকার, জাতীয় রাজস্ব বোর্ড</div>
            <h2 className="mt-1 text-lg font-semibold" lang="bn">কর চালানপত্র</h2>
            <div className="text-xs text-muted-foreground">Tax invoice · <span lang="bn">[বিধি ৪০ এর উপ-বিধি (১) এর দফা (গ) ও দফা (চ) দ্রষ্টব্য]</span> · Rule 40(1)(c),(f)</div>
          </header>
          <div className="grid gap-4 border-b py-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <BL bnText="নিবন্ধিত ব্যক্তির নাম" en="Registered person (supplier)" />
              <div className="font-medium">{companyOf(db).name} — {branch?.name}</div>
              <BL bnText="বিআইএন" en="BIN" />
              <Mono>{branch?.bin_no}</Mono>
              <BL bnText="চালানপত্র ইস্যুর ঠিকানা" en="Address of issue" />
              <div className="text-xs">{branch?.address}</div>
            </div>
            <div className="space-y-1.5">
              <BL bnText="ক্রেতার নাম" en="Buyer" />
              <div className="font-medium">{cust?.name}</div>
              <BL bnText="ক্রেতার বিআইএন" en="Buyer BIN" />
              <Mono>{inv.buyer_bin || "—"}</Mono>
              <BL bnText="সরবরাহের গন্তব্যস্থল" en="Destination of supply" />
              <div className="text-xs">{cust?.address}</div>
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3 border-b py-3 sm:grid-cols-4">
            <div><BL bnText="চালানপত্র নম্বর" en="Invoice serial" /><Mono className="font-semibold">{inv.mushak_serial ?? <span className="text-muted-foreground">on finalization</span>}</Mono></div>
            <div><BL bnText="ইস্যুর তারিখ" en="Date of issue" />{inv.issued_at ? <span>{fmtDate(inv.issued_at)} <span lang="bn" className="text-xs text-muted-foreground">({bn(fmtDate(inv.issued_at))})</span></span> : "—"}</div>
            <div><BL bnText="ইস্যুর সময়" en="Time of issue" />{inv.issued_at ? fmtTime(inv.issued_at) : "—"}</div>
            <div><BL bnText="মূল্যের ধরন" en="Pricing mode" />VAT-{inv.vat_mode === "EXCLUSIVE" ? "exclusive" : "inclusive"}</div>
          </div>

          <h3 className="mt-4 mb-1 font-semibold">Section A — Reimbursable statutory &amp; third-party disbursements</h3>
          <p className="mb-2 text-xs text-muted-foreground">At actuals · 0 % company VAT · each line backed by a receipt (FR-FIN-003)</p>
          <table className="w-full text-sm">
            <thead className="border-b text-left text-xs text-muted-foreground">
              <tr>
                <th className="py-1.5 pr-2 font-normal"><BL bnText="ক্রমিক" en="#" /></th>
                <th className="py-1.5 pr-2 font-normal"><BL bnText="বর্ণনা" en="Description" /></th>
                <th className="py-1.5 pr-2 font-normal">Receipt / voucher</th>
                <th className="py-1.5 text-right font-normal"><BL bnText="মূল্য (টাকায়)" en="Amount (Tk)" /></th>
              </tr>
            </thead>
            <tbody>
              {inv.section_a.map((l, i) => (
                <tr key={i} className="border-b last:border-0">
                  <td className="py-1.5 pr-2 tabular">{i + 1}</td>
                  <td className="py-1.5 pr-2">{l.description}</td>
                  <td className="py-1.5 pr-2">{l.receipt_ref ? <Mono className="text-xs">{l.receipt_ref}</Mono> : draft && can("finance.invoice.create") ? <ReceiptInput invoiceId={inv.id} index={i} /> : <span className="text-xs font-medium text-red-700">missing</span>}</td>
                  <td className="py-1.5 text-right"><Money value={l.amount} /></td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr className="font-medium">
                <td colSpan={3} className="py-1.5">Subtotal Section A</td>
                <td className="py-1.5 text-right"><Money value={inv.totals.reimbursable} /></td>
              </tr>
            </tfoot>
          </table>

          <h3 className="mt-5 mb-1 font-semibold">Section B — Taxable logistics service charges</h3>
          <p className="mb-2 text-xs text-muted-foreground">Mapped to effective-dated NBR service codes</p>
          <table className="w-full text-sm">
            <thead className="border-b text-left text-xs text-muted-foreground">
              <tr>
                <th className="py-1.5 pr-2 font-normal"><BL bnText="ক্রমিক" en="#" /></th>
                <th className="py-1.5 pr-2 font-normal"><BL bnText="সেবার বর্ণনা" en="Service" /></th>
                <th className="py-1.5 pr-2 font-normal"><BL bnText="সেবা কোড" en="Code" /></th>
                <th className="py-1.5 pr-2 text-right font-normal"><BL bnText="মোট মূল্য" en="Value (Tk)" /></th>
                <th className="py-1.5 pr-2 text-right font-normal"><BL bnText="মূসক হার" en="VAT rate" /></th>
                <th className="py-1.5 pr-2 text-right font-normal"><BL bnText="মূসকের পরিমাণ" en="VAT (Tk)" /></th>
                <th className="py-1.5 text-right font-normal"><BL bnText="করসহ মূল্য" en="Incl. VAT" /></th>
              </tr>
            </thead>
            <tbody>
              {inv.section_b.map((l, i) => (
                <tr key={i} className="border-b last:border-0">
                  <td className="py-1.5 pr-2 tabular">{i + 1}</td>
                  <td className="py-1.5 pr-2">{l.description}</td>
                  <td className="py-1.5 pr-2"><Mono className="text-xs">{l.service_code}</Mono></td>
                  <td className="py-1.5 pr-2 text-right"><Money value={l.amount} /></td>
                  <td className="py-1.5 pr-2 text-right tabular">{l.vat_rate === 0 ? "ZERO-RATED" : `${l.vat_rate}%`}</td>
                  <td className="py-1.5 pr-2 text-right"><Money value={l.vat} /></td>
                  <td className="py-1.5 text-right"><Money value={l.amount + l.vat} /></td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr className="font-medium">
                <td colSpan={3} className="py-1.5">Subtotal Section B</td>
                <td className="py-1.5 pr-2 text-right"><Money value={inv.totals.service} /></td>
                <td />
                <td className="py-1.5 pr-2 text-right"><Money value={inv.totals.vat} /></td>
                <td className="py-1.5 text-right"><Money value={inv.totals.service + inv.totals.vat} /></td>
              </tr>
            </tfoot>
          </table>

          <div className="mt-4 ml-auto max-w-sm space-y-1 border-t pt-3">
            <Row label="Section A (pass-through)" v={inv.totals.reimbursable} />
            <Row label="Section B (taxable value)" v={inv.totals.service} />
            <Row label="VAT @ 15 %" v={inv.totals.vat} />
            <Row label={<BL bnText="সর্বমোট" en="Grand total" />} v={inv.totals.grand} strong />
            {adj !== 0 && <Row label="Credit / debit notes" v={adj} />}
            <Row label="Received" v={-inv.paid_bdt} />
            <Row label="Balance due" v={outstanding(inv) || (draft ? inv.totals.grand - inv.paid_bdt : 0)} strong />
          </div>
          {inv.vds_applicable && <p className="mt-3 text-xs text-muted-foreground">VDS applicable: the buyer, if a withholding entity, deducts VAT at source on Section B and issues Mushak 6.6 (FR-FIN-004(e)).</p>}
          <footer className="mt-6 grid grid-cols-2 gap-6 border-t pt-4 text-xs sm:grid-cols-3">
            <div><BL bnText="প্রতিষ্ঠান কর্তৃপক্ষের দায়িত্বপ্রাপ্ত ব্যক্তির নাম" en="Authorized person" /><div className="mt-1 font-medium">{inv.finalized_by ? ix.user.get(inv.finalized_by)?.name : "—"}</div></div>
            <div><BL bnText="পদবী" en="Designation" /><div className="mt-1">{inv.finalized_by ? "Finance Controller" : "—"}</div></div>
            <div><BL bnText="স্বাক্ষর ও সীল" en="Signature & seal" /><div className="mt-1 h-8 border-b border-dashed">{inv.finalized_by && <span className="italic text-muted-foreground">digitally signed</span>}</div></div>
          </footer>
        </article>

        <div className="no-print space-y-4">
          {draft ? (
            <Section title="Finalization checks" description={`Serial ${serialPreview} will be allocated atomically`}>
              <ul className="space-y-1.5 text-sm">
                {checks.map((c) => (
                  <li key={c.label} className="flex items-start gap-2">
                    {c.ok ? <CheckCircle2Icon className="mt-0.5 size-4 shrink-0 text-emerald-600" aria-label="Pass" /> : <XCircleIcon className="mt-0.5 size-4 shrink-0 text-red-600" aria-label="Fail" />}
                    <span>{c.label}<span className="block text-xs text-muted-foreground">{c.detail}</span></span>
                  </li>
                ))}
              </ul>
            </Section>
          ) : (
            <Section title="Issue record">
              <KV cols={1} items={[["Mushak serial", <Mono key="s">{inv.mushak_serial}</Mono>], ["Supply date & time", fmtDateTime(inv.supply_at ?? inv.issued_at)], ["Issued", fmtDateTime(inv.issued_at)], ["Due", fmtDate(inv.due_date)], ["Drafted by", ix.user.get(inv.created_by)?.name], ["Finalized by", ix.user.get(inv.finalized_by ?? "")?.name]]} />
            </Section>
          )}
          <Section title="Receipts" description="Money receipts allocated (Step 28)">
            {receipts.length ? (
              <ul className="divide-y text-sm">
                {receipts.map((m) => (
                  <li key={m.id} className="py-2">
                    <div className="flex items-center gap-2"><Mono>{m.mr_no}</Mono>{m.type === "JOB_ADVANCE" && <StatusBadge value="JOB_ADVANCE" tone="sky" />}<span className="ml-auto"><Money value={m.amount_bdt} /></span></div>
                    <div className="text-xs text-muted-foreground">{m.method} {m.reference} · {fmtDate(m.received_at)}{m.vds_certificate ? ` · VDS ${m.vds_certificate}` : ""}</div>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-sm text-muted-foreground">Nothing received yet.</p>
            )}
          </Section>
          <Section title="Credit & debit notes" description="Only route to adjust a finalized invoice (SOD-05)">
            {notes.length ? (
              <ul className="divide-y text-sm">
                {notes.map((n) => (
                  <li key={n.id} className="space-y-1 py-2">
                    <div className="flex items-center gap-2"><Mono>{n.cn_no}</Mono><StatusBadge value={n.status} /><span className="ml-auto"><Money value={(n.type === "CREDIT" ? -1 : 1) * (n.amount_bdt + n.vat_bdt)} /></span></div>
                    <div className="text-xs text-muted-foreground">{n.reason} · by {ix.user.get(n.requested_by)?.name}</div>
                    {n.status === "PENDING_APPROVAL" && can("finance.credit_note.approve") && (
                      <div className="flex gap-1.5">
                        <Button size="xs" onClick={() => run((p) => approveCreditNote(n.id, p), "Note approved")}><CheckIcon /> Approve</Button>
                        <Button size="xs" variant="outline" onClick={() => run((p) => rejectNote(n.id, p), "Note rejected")}><XIcon /> Reject</Button>
                      </div>
                    )}
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-sm text-muted-foreground">None.</p>
            )}
          </Section>
          {posting && (
            <Section title="GL posting" description="Auto-posted to the sales register (FR-FIN-008)">
              <table className="w-full text-xs">
                <thead className="text-left text-muted-foreground"><tr><th className="font-normal">Account</th><th className="text-right font-normal">Dr</th><th className="text-right font-normal">Cr</th></tr></thead>
                <tbody>
                  {posting.lines.map((l) => (
                    <tr key={l.account} className="border-t">
                      <td className="py-1">{l.account} {ACCOUNTS[l.account]}</td>
                      <td className="py-1 text-right">{l.debit ? <Money value={l.debit} decimals={0} /> : ""}</td>
                      <td className="py-1 text-right">{l.credit ? <Money value={l.credit} decimals={0} /> : ""}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </Section>
          )}
        </div>
      </div>
      <NoteDialog open={noteOpen} onOpenChange={setNoteOpen} invoiceId={inv.id} max={inv.totals.service} />
    </>
  )
}

function Row({ label, v, strong }: { label: React.ReactNode; v: number; strong?: boolean }) {
  return (
    <div className={`flex items-end justify-between gap-4 ${strong ? "text-base font-semibold" : ""}`}>
      <span>{label}</span>
      <Money value={v} />
    </div>
  )
}

const receiptRefSchema = z.object({ ref: text("Receipt no.", 3, 40) })

function ReceiptInput({ invoiceId, index }: { invoiceId: string; index: number }) {
  const run = useRun()
  const form = useZodForm(receiptRefSchema, { ref: "" })
  return (
    <ZForm form={form} className="flex items-start gap-1" onSubmit={(v) => run((p) => setReceiptRef(invoiceId, index, v.ref, p), "Receipt linked")}>
      <ZInput name="ref" inputClassName="h-7 w-36 text-xs" placeholder="Link receipt no." aria-label="Receipt reference" />
      <ZSubmit size="xs" variant="outline">Link</ZSubmit>
    </ZForm>
  )
}

function noteSchema(max: number) {
  return z
    .object({ type: z.enum(["CREDIT", "DEBIT"]), amount: positive("Taxable value"), reason: text("Reason", 5, 500) })
    .refine((v) => v.type === "DEBIT" || v.amount <= max, { path: ["amount"], message: `A credit note can’t exceed the invoice’s taxable services (৳${max.toLocaleString("en-IN")})` })
}

function NoteDialog({ open, onOpenChange, invoiceId, max }: { open: boolean; onOpenChange: (o: boolean) => void; invoiceId: string; max: number }) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Request a credit or debit note</DialogTitle>
          <DialogDescription>The finalized invoice stays unchanged. The note is linked to it, approved by someone other than you (SOD-05) and reported in Mushak 9.1.</DialogDescription>
        </DialogHeader>
        {open && <NoteForm invoiceId={invoiceId} max={max} onClose={() => onOpenChange(false)} />}
      </DialogContent>
    </Dialog>
  )
}

function NoteForm({ invoiceId, max, onClose }: { invoiceId: string; max: number; onClose: () => void }) {
  const run = useRun()
  const form = useZodForm(noteSchema(max), { type: "CREDIT", amount: Number.NaN, reason: "" })
  const [type, amt] = form.watch(["type", "amount"])
  const n = Number(amt) || 0
  return (
    <ZForm form={form} className="grid gap-4" onSubmit={async (v) => { if (await run((p) => requestNote(invoiceId, v.type, v.amount, v.reason, p), "Note sent for approval")) onClose() }}>
      <div className="grid grid-cols-2 gap-3">
        <ZSelect name="type" label="Type" options={[{ value: "CREDIT", label: "Credit note (Mushak 6.7)" }, { value: "DEBIT", label: "Debit note (Mushak 6.8)" }]} />
        <ZInput
          name="amount"
          label="Taxable value (BDT)"
          type="number"
          min={0}
          step="0.01"
          inputMode="decimal"
          hint={`VAT 15 % = ৳${(n * 0.15).toLocaleString("en-IN", { maximumFractionDigits: 2 })}${type === "CREDIT" ? ` · max ৳${max.toLocaleString("en-IN")}` : ""}`}
        />
        <ZTextarea name="reason" label="Reason" className="col-span-2" placeholder="e.g. Agreed rebate on C&F commission" />
      </div>
      <DialogFooter>
        <Button type="button" variant="outline" onClick={onClose}>Cancel</Button>
        <ZSubmit>Submit for approval</ZSubmit>
      </DialogFooter>
    </ZForm>
  )
}
