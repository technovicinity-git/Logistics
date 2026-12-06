"use client"

import Link from "next/link"
import { useMemo, useState } from "react"
import { PlusIcon, SendIcon, StarIcon } from "lucide-react"
import { useDB } from "@/lib/store"
import { reference } from "@/lib/seed"
import { useIndex, placeName } from "@/lib/lookups"
import { outstanding } from "@/lib/kpi"
import { createInquiry } from "@/lib/crm"
import { postPreAlert, submitVendorBill } from "@/lib/finance"
import { submitFeedback } from "@/lib/mgmt"
import { fmtDate, labelize, MODE_LABEL } from "@/lib/format"
import type { Job } from "@/lib/types"
import { useSession } from "@/components/erp/session"
import { Section, Stat, StatusBadge, Mono, Money, EmptyState } from "@/components/erp/ui"
import { usePortalAs, usePortalRun } from "./portal-as"
import { useZodForm, ZCheckGroup, ZForm, ZInput, ZSelect, ZSubmit } from "@/components/erp/rhf"
import { count, hsCode, optText, orEmpty, positive, text, z } from "@/lib/validation"
import { Controller } from "react-hook-form"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"

export function PortalHome() {
  const { kind: role } = usePortalAs()
  if (role === "portal_customer") return <CustomerHome />
  if (role === "portal_agent") return <AgentHome />
  if (role === "portal_vendor") return <VendorHome />
  return <EmptyState title="Internal users use the main application"><Link className="text-primary underline" href="/">Go to the ERP</Link></EmptyState>
}

const STAGE_TEXT: Record<string, string> = { OPENED: "Booked", DOCS_PENDING: "Documents pending", DOCS_VERIFIED: "Documents verified", BOOKED: "Space booked", STUFFED: "Stuffed", IN_TRANSIT: "In transit", ARRIVED: "Arrived at port", GD_FILED: "Customs declaration filed", ASSESSED: "Duty assessed", DUTY_PAID: "Duty paid", RELEASED: "Released by customs", SHIPPED: "Shipped on board", IN_DELIVERY: "Out for delivery", DELIVERED: "Delivered", BILLED: "Invoiced", CLOSED: "Completed" }

function ShipmentTable({ jobs }: { jobs: Job[] }) {
  const ix = useIndex()
  if (!jobs.length) return <p className="text-sm text-muted-foreground">No shipments.</p>
  return (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead className="pl-4">Shipment</TableHead>
          <TableHead>Route</TableHead>
          <TableHead>Mode</TableHead>
          <TableHead>B/L · AWB</TableHead>
          <TableHead>ETA</TableHead>
          <TableHead className="pr-4">Status</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {jobs.map((j) => (
          <TableRow key={j.id}>
            <TableCell className="pl-4"><Link className="font-medium text-primary hover:underline" href={`/portal/track/${j.id}`}><Mono>{j.job_no}</Mono></Link><span className="block text-xs text-muted-foreground">{j.commodity}</span></TableCell>
            <TableCell className="text-xs">{placeName(ix, j.origin)} → {placeName(ix, j.destination)}</TableCell>
            <TableCell className="text-xs">{MODE_LABEL[j.mode]}</TableCell>
            <TableCell><Mono className="text-xs">{j.transport_doc_no ?? "—"}</Mono></TableCell>
            <TableCell className="text-xs">{fmtDate(j.eta)}</TableCell>
            <TableCell className="pr-4"><StatusBadge value={j.stage} label={STAGE_TEXT[j.stage]} /></TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  )
}

/* ---------------- customer ---------------- */

function CustomerHome() {
  const db = useDB()
  const { can } = useSession()
  const [inq, setInq] = useState(false)
  const party = usePortalAs().partyId
  const jobs = db.jobs.filter((j) => j.customer_id === party).sort((a, b) => b.opened_at.localeCompare(a.opened_at))
  const invoices = db.invoices.filter((i) => i.customer_id === party && i.status === "FINALIZED")
  const receipts = db.money_receipts.filter((m) => m.customer_id === party)
  const inquiries = db.inquiries.filter((i) => i.customer_id === party).slice(0, 5)
  const surveys = jobs.filter((j) => ["DELIVERED", "BILLED", "CLOSED"].includes(j.stage) && !db.feedback.some((f) => f.job_id === j.id))
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end gap-3">
        <div className="flex-1">
          <h1 className="text-2xl font-semibold">Your shipments</h1>
          <p className="text-sm text-muted-foreground">Track cargo, download documents and invoices, and request new quotes.</p>
        </div>
        {can("portal.inquiry.create") && <Button onClick={() => setInq(true)}><PlusIcon /> Request a quote</Button>}
      </div>
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat label="Active shipments" value={jobs.filter((j) => j.status === "ACTIVE").length} />
        <Stat label="Delivered" value={jobs.filter((j) => ["DELIVERED", "BILLED", "CLOSED"].includes(j.stage)).length} />
        <Stat label="Amount due" value={<Money value={invoices.reduce((s, i) => s + outstanding(i), 0)} short />} />
        <Stat label="Open quote requests" value={inquiries.filter((i) => !["WON", "LOST"].includes(i.status)).length} />
      </div>
      {surveys.length > 0 && can("portal.feedback.submit") && surveys.map((j) => <Survey key={j.id} job={j} />)}
      <Section title="Shipments" contentClassName="px-0"><ShipmentTable jobs={jobs} /></Section>
      <div className="grid gap-4 lg:grid-cols-2">
        <Section title="Invoices" description="Mushak 6.3 tax invoices issued to you">
          {invoices.length ? (
            <ul className="divide-y text-sm">
              {invoices.map((i) => (
                <li key={i.id} className="flex flex-wrap items-center gap-2 py-2">
                  <Mono>{i.mushak_serial}</Mono>
                  <span className="text-xs text-muted-foreground">{fmtDate(i.issued_at)} · due {fmtDate(i.due_date)}</span>
                  <span className="ml-auto"><Money value={i.totals.grand + (i.adjust_bdt ?? 0)} decimals={0} /></span>
                  {outstanding(i) > 0.5 ? <StatusBadge value="DUE" tone="amber" label={`Due ৳${Math.round(outstanding(i)).toLocaleString("en-IN")}`} /> : <StatusBadge value="PAID" tone="green" label="Paid" />}
                </li>
              ))}
            </ul>
          ) : <p className="text-sm text-muted-foreground">No invoices yet.</p>}
        </Section>
        <Section title="Payments received" description="Money receipts">
          {receipts.length ? (
            <ul className="divide-y text-sm">
              {receipts.map((m) => <li key={m.id} className="flex items-center gap-2 py-2"><Mono>{m.mr_no}</Mono><span className="text-xs text-muted-foreground">{labelize(m.method)} · {fmtDate(m.received_at)}</span><span className="ml-auto"><Money value={m.amount_bdt} decimals={0} /></span></li>)}
            </ul>
          ) : <p className="text-sm text-muted-foreground">None recorded.</p>}
        </Section>
      </div>
      {inquiries.length > 0 && (
        <Section title="Quote requests">
          <ul className="divide-y text-sm">
            {inquiries.map((i) => <li key={i.id} className="flex items-center gap-2 py-2"><Mono>{i.inq_no}</Mono><span>{i.commodity}</span><span className="text-xs text-muted-foreground">{MODE_LABEL[i.mode]} · {i.origin} → {i.destination}</span><span className="ml-auto"><StatusBadge value={i.status} /></span></li>)}
          </ul>
        </Section>
      )}
      <QuoteDialog open={inq} onOpenChange={setInq} />
    </div>
  )
}

const surveySchema = z
  .object({
    csat: count("Rating", 0, 5).min(1, "Pick 1 to 5 stars"),
    nps: z.string().regex(/^(10|[0-9])$/, "Pick 0 to 10"),
    rootCause: z.string(),
    comment: optText("Comment", 500),
  })
  .refine((v) => v.csat > 2 || !!v.rootCause, { path: ["rootCause"], message: "Tell us what went wrong" })

function Survey({ job }: { job: Job }) {
  const run = usePortalRun()
  const form = useZodForm(surveySchema, { csat: 0, nps: "9", rootCause: "", comment: "" })
  const csat = Number(form.watch("csat"))
  return (
    <Section title={`How did we do on ${job.job_no}?`} description="Takes 20 seconds. Low scores go straight to the branch manager.">
      <ZForm
        form={form}
        className="flex flex-wrap items-start gap-4"
        onSubmit={(v) => run((p) => submitFeedback({ jobId: job.id, csat: v.csat, nps: Number(v.nps), rootCause: v.csat <= 2 ? v.rootCause : null, comment: v.comment }, p), "Thank you for your feedback")}
      >
        <Controller
          control={form.control}
          name="csat"
          render={({ field, fieldState }) => (
            <div className="grid gap-1">
              <span className="flex gap-1" role="radiogroup" aria-label="Satisfaction" aria-invalid={!!fieldState.error}>
                {[1, 2, 3, 4, 5].map((n) => (
                  <button key={n} type="button" role="radio" aria-checked={field.value === n} aria-label={`${n} star`} onClick={() => field.onChange(n)} onBlur={field.onBlur}>
                    <StarIcon className={`size-7 ${n <= Number(field.value) ? "fill-amber-400 text-amber-400" : "text-zinc-300"}`} />
                  </button>
                ))}
              </span>
              {fieldState.error && <p role="alert" className="text-xs text-destructive">{fieldState.error.message}</p>}
            </div>
          )}
        />
        <ZSelect name="nps" label="Likely to recommend us (0–10)" options={Array.from({ length: 11 }, (_, i) => ({ value: String(i), label: String(i) }))} />
        {csat > 0 && csat <= 2 && <ZSelect name="rootCause" label="What went wrong?" placeholder="Choose…" options={["DELAY", "CARGO_DAMAGE", "BILLING_DISPUTE", "DOC_MISMATCH"].map((x) => ({ value: x, label: labelize(x) }))} />}
        <ZInput name="comment" label="Comment (optional)" className="min-w-56 flex-1" />
        <ZSubmit className="mt-5">Send</ZSubmit>
      </ZForm>
    </Section>
  )
}

const LOCODE = z.string().trim().toUpperCase().regex(/^[A-Z]{5}$/, "Use a 5-letter UN/LOCODE, e.g. CNSHA")
const quoteSchema = z
  .object({
    direction: z.enum(["IMPORT", "EXPORT"]),
    mode: z.enum(["SEA_FCL", "SEA_LCL", "AIR", "LAND"]),
    origin: LOCODE,
    destination: LOCODE,
    commodity: text("Commodity", 3, 120),
    hs_code: orEmpty(hsCode),
    packages: count("Packages", 1),
    gross_weight_kg: positive("Gross weight"),
    volume_cbm: positive("Volume"),
    cargo_value_usd: positive("Cargo value"),
  })
  .refine((v) => v.origin !== v.destination, { path: ["destination"], message: "From and To must be different places" })

function QuoteDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (o: boolean) => void }) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>Request a quote</DialogTitle>
          <DialogDescription>Our pricing team replies with a quotation, usually the same working day.</DialogDescription>
        </DialogHeader>
        {open && <QuoteForm onClose={() => onOpenChange(false)} />}
      </DialogContent>
    </Dialog>
  )
}

function QuoteForm({ onClose }: { onClose: () => void }) {
  const db = useDB()
  const run = usePortalRun()
  const { partyId } = usePortalAs()
  const party = db.parties.find((p) => p.id === partyId)
  const places = [...new Set([...reference.ports.map((p) => p.code), ...reference.locations.map((l) => l.locode)])]
  const form = useZodForm(quoteSchema, { direction: "IMPORT", mode: "SEA_FCL", origin: "", destination: "", commodity: "", hs_code: "", packages: Number.NaN, gross_weight_kg: Number.NaN, volume_cbm: Number.NaN, cargo_value_usd: Number.NaN })
  const upper = (v: string) => v.toUpperCase()
  return (
    <ZForm
      form={form}
      className="grid gap-4"
      onSubmit={async (f) => {
        const ok = await run((p) => createInquiry({ customer_id: party?.id ?? null, lead_name: null, branch_id: party?.branch_id ?? reference.branches[0].id, direction: f.direction, mode: f.mode, incoterm: "FOB", origin: f.origin, destination: f.destination, commodity: f.commodity, hs_code: f.hs_code, packages: f.packages, gross_weight_kg: f.gross_weight_kg, net_weight_kg: f.gross_weight_kg * 0.95, volume_cbm: f.volume_cbm, containers: f.mode === "SEA_FCL" ? [{ type: "40HC", count: 1 }] : [], warehousing: false, bonded: false, cargo_value_usd: f.cargo_value_usd }, p).error, "Quote request sent")
        if (ok) onClose()
      }}
    >
      <datalist id="portal-places">{places.map((p) => <option key={p} value={p} />)}</datalist>
      <div className="grid grid-cols-2 gap-3">
        <ZSelect name="direction" label="Direction" options={[{ value: "IMPORT", label: "Import" }, { value: "EXPORT", label: "Export" }]} />
        <ZSelect name="mode" label="Mode" options={Object.entries(MODE_LABEL).map(([v, l]) => ({ value: v, label: l }))} />
        <ZInput name="origin" label="From (UN/LOCODE)" list="portal-places" transform={upper} placeholder="e.g. CNSHA" />
        <ZInput name="destination" label="To (UN/LOCODE)" list="portal-places" transform={upper} placeholder="e.g. BDCGP" />
        <ZInput name="commodity" label="Commodity" />
        <ZInput name="hs_code" label="HS code (if known)" inputMode="numeric" transform={(v) => v.replace(/\D/g, "").slice(0, 8)} />
        <ZInput name="packages" label="Packages" type="number" min={1} placeholder="e.g. 100" />
        <ZInput name="gross_weight_kg" label="Gross weight (kg)" type="number" min={0} placeholder="e.g. 5000" />
        <ZInput name="volume_cbm" label="Volume (CBM)" type="number" min={0} step="0.01" placeholder="e.g. 20" />
        <ZInput name="cargo_value_usd" label="Cargo value (USD)" type="number" min={0} placeholder="e.g. 20000" />
      </div>
      <DialogFooter>
        <Button type="button" variant="outline" onClick={onClose}>Cancel</Button>
        <ZSubmit><SendIcon /> Send request</ZSubmit>
      </DialogFooter>
    </ZForm>
  )
}

/* ---------------- overseas agent ---------------- */

function AgentHome() {
  const db = useDB()
  const jobs = useMemo(() => db.jobs.filter((j) => j.direction === "IMPORT" && j.origin.startsWith("CN") && j.status === "ACTIVE"), [db.jobs])
  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-2xl font-semibold">Origin shipments</h1>
        <p className="text-sm text-muted-foreground">China-origin imports you handle as origin agent. Send pre-alerts and upload origin documents (invoice, packing list, B/L, certificate of origin) before the vessel arrives.</p>
      </div>
      <Section title="Shipments" contentClassName="px-0"><ShipmentTable jobs={jobs} /></Section>
      <Section title="Send a pre-alert" description="Posts to the shipment timeline and notifies the freight coordinator">
        <ul className="divide-y">
          {jobs.filter((j) => ["OPENED", "DOCS_PENDING", "DOCS_VERIFIED", "BOOKED", "STUFFED", "IN_TRANSIT"].includes(j.stage)).map((j) => (
            <PreAlertRow key={j.id} job={j} />
          ))}
        </ul>
      </Section>
    </div>
  )
}

const preAlertSchema = z.object({ message: text("Pre-alert", 10, 500) })

function PreAlertRow({ job }: { job: Job }) {
  const run = usePortalRun()
  const form = useZodForm(preAlertSchema, { message: "" })
  return (
    <li className="py-2 text-sm">
      <ZForm form={form} className="flex flex-wrap items-start gap-2" onSubmit={async (v) => { if (await run((p) => postPreAlert(job.id, v.message, p), "Pre-alert sent")) form.reset() }}>
        <Mono className="pt-1.5">{job.job_no}</Mono>
        <ZInput name="message" aria-label={`Pre-alert for ${job.job_no}`} className="min-w-64 flex-1" placeholder="e.g. Sailed 01 Dec on MV …, OBL couriered DHL 1234" />
        <ZSubmit size="sm"><SendIcon /> Send</ZSubmit>
      </ZForm>
    </li>
  )
}

/* ---------------- hired transport vendor ---------------- */

const vendorBillSchema = z.object({
  tripIds: z.array(z.string()).min(1, "Tick at least one trip"),
  vendorRef: text("Your bill no.", 3, 40),
  amount: positive("Amount"),
})

function VendorHome() {
  const db = useDB()
  const ix = useIndex()
  const run = usePortalRun()
  const party = usePortalAs().partyId
  const bills = db.vendor_bills.filter((b) => b.vendor_id === party)
  const billed = new Set(bills.flatMap((b) => b.trip_ids))
  const trips = db.trips.filter((t) => billed.has(t.id) || ix.vehicle.get(t.vehicle_id ?? "")?.vendor_id === party)
  const unbilled = trips.filter((t) => !billed.has(t.id) && t.status === "DELIVERED")
  const form = useZodForm(vendorBillSchema, { tripIds: [], vendorRef: "", amount: Number.NaN })
  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-2xl font-semibold">Trips & payments</h1>
        <p className="text-sm text-muted-foreground">Submit trip bills after delivery and follow them through verification, approval and payment. TDS (5 %) and VDS (10 %) are withheld at source as required.</p>
      </div>
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat label="Trips" value={trips.length} />
        <Stat label="Bills in process" value={bills.filter((b) => b.status !== "PAID").length} />
        <Stat label="Awaiting payment" value={<Money value={bills.filter((b) => b.status !== "PAID").reduce((s, b) => s + b.net_payable_bdt, 0)} short />} />
        <Stat label="Paid to date" value={<Money value={bills.filter((b) => b.status === "PAID").reduce((s, b) => s + b.net_payable_bdt, 0)} short />} tone="good" />
      </div>
      <Section title="Submit a trip bill" description="Delivered trips not yet billed">
        {unbilled.length === 0 ? (
          <p className="text-sm text-muted-foreground">All your delivered trips are billed.</p>
        ) : (
          <ZForm form={form} className="space-y-3" onSubmit={async (v) => { if (await run((p) => submitVendorBill(v, p), "Bill submitted")) form.reset() }}>
            <ZCheckGroup
              name="tripIds"
              label="Trips on this bill"
              options={unbilled.map((t) => ({ value: t.id, label: <><Mono>{t.trip_no}</Mono><span className="text-xs text-muted-foreground">{t.route} · delivered {fmtDate(t.delivered_at)}</span></> }))}
            />
            <div className="flex flex-wrap items-start gap-2">
              <ZInput name="vendorRef" label="Your bill no." className="w-48" />
              <ZInput name="amount" label="Amount (BDT)" type="number" min={1} inputMode="numeric" className="w-40" />
              <ZSubmit className="mt-5">Submit bill</ZSubmit>
            </div>
          </ZForm>
        )}
      </Section>
      <Section title="Your bills" contentClassName="px-0">
        <Table>
          <TableHeader><TableRow><TableHead className="pl-4">Bill</TableHead><TableHead>Trips</TableHead><TableHead className="text-right">Gross</TableHead><TableHead className="text-right">TDS + VDS</TableHead><TableHead className="text-right">Net payable</TableHead><TableHead className="pr-4">Status</TableHead></TableRow></TableHeader>
          <TableBody>
            {bills.map((b) => (
              <TableRow key={b.id}>
                <TableCell className="pl-4"><Mono>{b.bill_no}</Mono><span className="block text-xs text-muted-foreground">Your ref {b.vendor_ref}</span></TableCell>
                <TableCell className="text-xs">{b.trip_ids.map((t) => ix.trip.get(t)?.trip_no).join(", ")}</TableCell>
                <TableCell className="text-right"><Money value={b.amount_bdt} decimals={0} /></TableCell>
                <TableCell className="text-right"><Money value={b.tds_bdt + b.vds_bdt} decimals={0} /></TableCell>
                <TableCell className="text-right font-medium"><Money value={b.net_payable_bdt} decimals={0} /></TableCell>
                <TableCell className="pr-4"><StatusBadge value={b.status} />{b.voucher_no && <Mono className="block text-[11px] text-muted-foreground">{b.voucher_no}</Mono>}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </Section>
    </div>
  )
}
