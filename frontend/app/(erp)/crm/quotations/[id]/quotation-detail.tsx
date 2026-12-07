"use client"

import { companyOf } from "@/lib/settings"

import Link from "next/link"
import { useState } from "react"
import { useRouter } from "next/navigation"
import { ArrowLeftIcon, BriefcaseIcon, PrinterIcon, SendIcon, ThumbsDownIcon, TrophyIcon, ShieldCheckIcon } from "lucide-react"
import { useDB } from "@/lib/store"
import { useIndex, placeName } from "@/lib/lookups"
import { convertToJob, creditGate, markQuotation, sendQuotation } from "@/lib/crm"
import { overrideCredit } from "@/lib/workflow"
import { reference } from "@/lib/seed"
import { fmtDate, fmtDateTime, MODE_LABEL, num, labelize } from "@/lib/format"
import { Guard, Can, useSession } from "@/components/erp/session"
import { PageHeader, Section, KV, StatusBadge, Mono, Money, EmptyState, Callout, RowLink } from "@/components/erp/ui"
import { CreditGatePanel } from "@/components/erp/crm-bits"
import { LeadBanner } from "@/components/erp/customer-dialog"
import { WithParams } from "@/components/erp/params"
import { useRun } from "@/components/erp/actions"
import { Button } from "@/components/ui/button"
import { useZodForm, ZForm, ZInput, ZSubmit } from "@/components/erp/rhf"
import { z } from "@/lib/validation"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { LogoMark } from "@/components/erp/logo"

export function QuotationDetail({ params }: { params: Promise<{ id: string }> }) {
  return (
    <Guard cap="crm.quotation.view" module="M1">
      <WithParams params={params}>{({ id }) => <Quote id={id} />}</WithParams>
    </Guard>
  )
}

function Quote({ id }: { id: string }) {
  const db = useDB()
  const ix = useIndex()
  const run = useRun()
  const router = useRouter()
  const { ownWork } = useSession()
  const [wonOpen, setWonOpen] = useState(false)
  const q = db.quotations.find((x) => x.id === id)
  if (!q) return <EmptyState title="Quotation not found" />
  const inq = db.inquiries.find((i) => i.id === q.inquiry_id)!
  const cs = db.cost_sheets.find((c) => c.id === q.cost_sheet_id)
  const cust = ix.party.get(q.customer_id ?? "")
  const branch = reference.branches.find((b) => b.id === inq.branch_id)
  const job = db.jobs.find((j) => j.quotation_id === q.id)
  const gate = creditGate(db, q.customer_id, q.service_fee_bdt + q.vat_bdt, inq.direction)
  const status = q.credit_gate ?? (gate.ok ? "PASSED" : "BLOCKED")
  const live = q.status === "SENT" || q.status === "NEGOTIATION"
  const reimb = cs?.lines.filter((l) => l.is_reimbursable) ?? []
  const svc = cs?.lines.filter((l) => !l.is_reimbursable) ?? []

  const convert = async () => {
    let jid: string | null = null
    const ok = await run((p) => {
      const r = convertToJob(q.id, p)
      jid = r.id
      return r.error
    }, "Job opened from quotation")
    if (ok && jid) router.push(`/jobs/${jid}`)
  }

  return (
    <>
      <Link href="/crm/quotations" className="no-print mb-2 inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
        <ArrowLeftIcon className="size-4" /> Quotations
      </Link>
      <PageHeader
        eyebrow="M1 · CRM"
        steps="Step 3"
        title={
          <span className="flex flex-wrap items-center gap-3">
            <Mono className="text-xl">{q.qt_no}</Mono> <StatusBadge value={q.status} />
          </span>
        }
        description={
          <>
            {cust?.name ?? inq.lead_name} · inquiry <RowLink href={`/crm/inquiries/${inq.id}`}>{inq.inq_no}</RowLink>
            {cs && (
              <>
                {" "}· cost sheet <RowLink href={`/crm/cost-sheets/${cs.id}`}>{cs.cs_no}</RowLink>
              </>
            )}
          </>
        }
        actions={
          <div className="no-print flex flex-wrap gap-2">
            <Button variant="outline" onClick={() => window.print()}>
              <PrinterIcon /> Print
            </Button>
            {q.status === "DRAFT" && (
              <Can cap="crm.quotation.send">
                <Button onClick={() => run((p) => sendQuotation(q.id, p), "Quotation sent to customer")}>
                  <SendIcon /> Send to customer
                </Button>
              </Can>
            )}
            {live && (
              <Can cap="crm.quotation.send">
                <Button variant="outline" onClick={() => run((p) => markQuotation(q.id, "LOST", "", p), "Marked lost")}>
                  <ThumbsDownIcon /> Lost
                </Button>
                <Button disabled={!q.customer_id} title={q.customer_id ? undefined : "Create the customer from the lead first"} onClick={() => setWonOpen(true)}>
                  <TrophyIcon /> Mark won
                </Button>
              </Can>
            )}
            {q.status === "WON" && !job && (
              <Can cap="jobs.job.create">
                <Button onClick={convert}>
                  <BriefcaseIcon /> Convert to job
                </Button>
              </Can>
            )}
            {job && (
              <Button variant="outline" nativeButton={false} render={<Link href={`/jobs/${job.id}`} />}>
                <BriefcaseIcon /> {job.job_no}
              </Button>
            )}
          </div>
        }
      />

      {!q.customer_id && q.status !== "LOST" && q.status !== "EXPIRED" && (
        <Can cap="crm.customer.create">
          <LeadBanner inquiryId={inq.id} leadName={inq.lead_name ?? "Lead"} branchId={inq.branch_id} />
        </Can>
      )}
      {status === "BLOCKED" && live && q.customer_id && (
        <div className="no-print mb-4">
          <Callout tone="critical" title="Job opening blocked by the Credit & KYC gate">
            The quote can be won, but no job opens until a Finance Controller approves a documented credit override (SOD-02). The person who raised the quote can’t approve it.
          </Callout>
        </div>
      )}
      {q.status === "WON" && !job && (
        <div className="no-print mb-4">
          <Callout tone="good" title="Won: cost sheet frozen as the Job Cost Baseline">
            Work order {q.work_order_no}. Operations converts the quote into a job with its document checklist, BSW permit tracker and cost buckets (Step 4).
          </Callout>
        </div>
      )}

      <div className="grid gap-4 lg:grid-cols-3">
        <article className="rounded-xl border bg-card p-6 shadow-sm lg:col-span-2 print:border-0 print:shadow-none">
          <header className="flex flex-wrap items-start justify-between gap-4 border-b pb-4">
            <div>
              <div className="flex items-center gap-2 text-lg font-semibold"><LogoMark className="size-9" />{companyOf(db).name}</div>
              <div className="text-xs text-muted-foreground">{branch?.name} · {branch?.address}</div>
              <div className="text-xs text-muted-foreground">BIN {branch?.bin_no}</div>
            </div>
            <div className="text-right text-sm">
              <div className="text-xs tracking-wide text-muted-foreground uppercase">Quotation</div>
              <Mono className="text-base font-semibold">{q.qt_no}</Mono>
              <div className="text-xs text-muted-foreground">Version {q.version} · valid until {fmtDate(q.valid_until)}</div>
            </div>
          </header>
          <div className="grid gap-4 border-b py-4 text-sm sm:grid-cols-2">
            <div>
              <div className="text-xs text-muted-foreground">To</div>
              <div className="font-medium">{cust?.name ?? inq.lead_name}</div>
              <div className="text-xs text-muted-foreground">{cust?.address}</div>
              {cust && <div className="text-xs text-muted-foreground">BIN {cust.bin_no} · Attn: {cust.contact_person}</div>}
            </div>
            <KV
              cols={1}
              items={[
                ["Service", `${labelize(inq.direction)} · ${MODE_LABEL[inq.mode]} · ${inq.incoterm}`],
                ["Lane", `${placeName(ix, inq.origin)} → ${placeName(ix, inq.destination)}`],
                ["Cargo", `${inq.commodity} (HS ${inq.hs_code}) · ${num(inq.packages)} pkgs · ${num(inq.gross_weight_kg)} kg`],
                ["Equipment", inq.containers.length ? inq.containers.map((c) => `${c.count} × ${c.type}`).join(", ") : `${num(inq.chargeable_weight_kg ?? inq.gross_weight_kg)} kg chargeable`],
              ]}
            />
          </div>

          <QuoteBlock title="A · Pass-through costs (reimbursable at actuals, no VAT)" lines={reimb.map((l) => [l.description, l.sell_bdt])} subtotal={q.reimbursable_estimate_bdt} note="Estimates. Billed against official receipts in Section A of the Mushak 6.3 invoice." />
          <QuoteBlock title="B · Agency services (taxable)" lines={svc.map((l) => [`${l.description}${l.service_code ? ` (${l.service_code})` : ""}`, l.sell_bdt])} subtotal={q.service_fee_bdt} />

          <div className="ml-auto mt-4 w-full max-w-xs space-y-1 text-sm">
            <Row label="Pass-through estimate" value={q.reimbursable_estimate_bdt} />
            <Row label="Agency services" value={q.service_fee_bdt} />
            <Row label={`VAT 15% on services (${q.vat_mode === "EXCLUSIVE" ? "exclusive" : "inclusive"})`} value={q.vat_bdt} />
            <div className="flex justify-between border-t pt-1.5 text-base font-semibold">
              <span>Total</span>
              <Money value={q.total_bdt} />
            </div>
          </div>

          <footer className="mt-6 border-t pt-3 text-xs text-muted-foreground">
            <div>Payment terms: {q.payment_terms}.{q.free_time_days ? ` Port free time assumed: ${q.free_time_days} days; demurrage and detention beyond that are billed at actuals.` : ""}</div>
            <div className="mt-1">Duty and taxes are estimates at today’s tariff and customs FX rate; customs assessment (Step 14) is final.</div>
          </footer>
        </article>

        <div className="no-print space-y-4">
          <Section title="Lifecycle">
            <KV
              cols={1}
              items={[
                ["Prepared by", ix.user.get(q.created_by)?.name],
                ["Sent", fmtDateTime(q.sent_at)],
                ["Decided", fmtDateTime(q.decided_at)],
                ["Work order", q.work_order_no ?? "—"],
                ["Job", job ? <RowLink key="j" href={`/jobs/${job.id}`}>{job.job_no}</RowLink> : "—"],
              ]}
            />
          </Section>
          {cust && (
            <CreditGatePanel
              checks={gate.checks}
              ok={gate.ok}
              status={status}
              action={
                status === "BLOCKED" ? (
                  <Can cap="crm.credit.approve_override" fallback={<p className="text-xs text-muted-foreground">Needs a Finance Controller override (SOD-02).</p>}>
                    <Button size="sm" disabled={ownWork(q.created_by)} onClick={() => run((p) => overrideCredit(q.id, p), "Credit override approved (SOD-02)")}>
                      <ShieldCheckIcon /> Approve credit override
                    </Button>
                  </Can>
                ) : undefined
              }
            />
          )}
        </div>
      </div>

      <Dialog open={wonOpen} onOpenChange={setWonOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Mark {q.qt_no} as won</DialogTitle>
            <DialogDescription>Record the signed Service Agreement / Work Order. Winning freezes cost sheet {cs?.cs_no} as the Job Cost Baseline.</DialogDescription>
          </DialogHeader>
          {wonOpen && <WonForm suggestion={`WO-${cust?.code ?? "CUS"}-${q.qt_no.split("-")[2] ?? q.version}`} onClose={() => setWonOpen(false)} onSubmit={(wo) => run((p) => markQuotation(q.id, "WON", wo, p), "Quotation won and baseline frozen")} />}
        </DialogContent>
      </Dialog>
    </>
  )
}

const wonSchema = z.object({
  wo: z.string().trim().min(1, "Work order number is required").regex(/^[A-Za-z0-9/-]{3,40}$/, "Work order no.: 3–40 letters, digits, - or /"),
})

function WonForm({ suggestion, onClose, onSubmit }: { suggestion: string; onClose: () => void; onSubmit: (wo: string) => Promise<boolean> }) {
  const form = useZodForm(wonSchema, { wo: "" })
  return (
    <ZForm form={form} className="grid gap-4" onSubmit={async (v) => { if (await onSubmit(v.wo)) onClose() }}>
      <div className="grid gap-1.5">
        <ZInput
          name="wo"
          label="Work order number"
          placeholder={suggestion}
          inputClassName="font-mono"
          autoFocus
          hint="Copy it from the customer’s signed Service Agreement / Work Order (their PO or WO reference). It is printed on the job and on every invoice."
        />
        <Button type="button" variant="link" size="xs" className="justify-self-start px-0" onClick={() => form.setValue("wo", suggestion, { shouldValidate: true })}>
          No customer reference? Use {suggestion}
        </Button>
      </div>
      <DialogFooter>
        <Button type="button" variant="outline" onClick={onClose}>Cancel</Button>
        <ZSubmit>Confirm won</ZSubmit>
      </DialogFooter>
    </ZForm>
  )
}

function QuoteBlock({ title, lines, subtotal, note }: { title: string; lines: [string, number][]; subtotal: number; note?: string }) {
  return (
    <section className="border-b py-3">
      <h3 className="mb-2 text-sm font-semibold">{title}</h3>
      <ul className="space-y-1 text-sm">
        {lines.map(([d, v], i) => (
          <li key={i} className="flex justify-between gap-4">
            <span>{d}</span>
            <Money value={v} />
          </li>
        ))}
        {lines.length === 0 && <li className="text-muted-foreground">None</li>}
      </ul>
      <div className="mt-2 flex justify-between text-sm font-medium">
        <span>Subtotal</span>
        <Money value={subtotal} />
      </div>
      {note && <p className="mt-1 text-xs text-muted-foreground">{note}</p>}
    </section>
  )
}

function Row({ label, value }: { label: string; value: number }) {
  return (
    <div className="flex justify-between gap-4">
      <span className="text-muted-foreground">{label}</span>
      <Money value={value} />
    </div>
  )
}
