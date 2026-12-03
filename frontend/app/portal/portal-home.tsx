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
import type { Direction, Job, Mode } from "@/lib/types"
import { useSession } from "@/components/erp/session"
import { Section, Stat, StatusBadge, Mono, Money, EmptyState } from "@/components/erp/ui"
import { useRun } from "@/components/erp/actions"
import { Fld } from "@/components/erp/form"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Checkbox } from "@/components/ui/checkbox"
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"

export function PortalHome() {
  const { perms } = useSession()
  const role = perms?.role.id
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
  const { perms, can } = useSession()
  const [inq, setInq] = useState(false)
  const party = perms?.user.party_id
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

function Survey({ job }: { job: Job }) {
  const run = useRun()
  const [csat, setCsat] = useState(0)
  const [nps, setNps] = useState(9)
  const [rc, setRc] = useState("")
  const [comment, setComment] = useState("")
  return (
    <Section title={`How did we do on ${job.job_no}?`} description="Takes 20 seconds. Low scores go straight to the branch manager.">
      <div className="flex flex-wrap items-center gap-4">
        <span className="flex gap-1" role="radiogroup" aria-label="Satisfaction">
          {[1, 2, 3, 4, 5].map((n) => (
            <button key={n} type="button" role="radio" aria-checked={csat === n} aria-label={`${n} star`} onClick={() => setCsat(n)}>
              <StarIcon className={`size-7 ${n <= csat ? "fill-amber-400 text-amber-400" : "text-zinc-300"}`} />
            </button>
          ))}
        </span>
        <Fld label="Likely to recommend us (0–10)">
          <NativeSelect value={String(nps)} onChange={(e) => setNps(Number(e.target.value))}>{Array.from({ length: 11 }, (_, i) => <NativeSelectOption key={i} value={String(i)}>{i}</NativeSelectOption>)}</NativeSelect>
        </Fld>
        {csat > 0 && csat <= 2 && (
          <Fld label="What went wrong?">
            <NativeSelect value={rc} onChange={(e) => setRc(e.target.value)}>
              <NativeSelectOption value="">Choose…</NativeSelectOption>
              {["DELAY", "CARGO_DAMAGE", "BILLING_DISPUTE", "DOC_MISMATCH"].map((x) => <NativeSelectOption key={x} value={x}>{labelize(x)}</NativeSelectOption>)}
            </NativeSelect>
          </Fld>
        )}
        <Input className="min-w-56 flex-1" placeholder="Comment (optional)" value={comment} onChange={(e) => setComment(e.target.value)} />
        <Button disabled={!csat} onClick={() => run((p) => submitFeedback({ jobId: job.id, csat, nps, rootCause: rc || null, comment }, p), "Thank you for your feedback")}>Send</Button>
      </div>
    </Section>
  )
}

function QuoteDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (o: boolean) => void }) {
  const db = useDB()
  const run = useRun()
  const { perms } = useSession()
  const party = db.parties.find((p) => p.id === perms?.user.party_id)
  const [f, setF] = useState({ direction: "IMPORT" as Direction, mode: "SEA_FCL" as Mode, origin: "CNSHA", destination: "BDCGP", commodity: "", hs_code: "", packages: 100, gross_weight_kg: 5000, volume_cbm: 20, cargo_value_usd: 20000, containers: 1, incoterm: "FOB" })
  const set = <K extends keyof typeof f>(k: K, v: (typeof f)[K]) => setF((x) => ({ ...x, [k]: v }))
  const places = [...reference.ports.map((p) => p.code), ...reference.locations.map((l) => l.locode)]
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>Request a quote</DialogTitle>
          <DialogDescription>Our pricing team replies with a quotation, usually the same working day.</DialogDescription>
        </DialogHeader>
        <datalist id="portal-places">{places.map((p) => <option key={p} value={p} />)}</datalist>
        <div className="grid grid-cols-2 gap-3">
          <Fld label="Direction"><NativeSelect className="w-full" value={f.direction} onChange={(e) => set("direction", e.target.value as Direction)}><NativeSelectOption value="IMPORT">Import</NativeSelectOption><NativeSelectOption value="EXPORT">Export</NativeSelectOption></NativeSelect></Fld>
          <Fld label="Mode"><NativeSelect className="w-full" value={f.mode} onChange={(e) => set("mode", e.target.value as Mode)}>{Object.entries(MODE_LABEL).map(([v, l]) => <NativeSelectOption key={v} value={v}>{l}</NativeSelectOption>)}</NativeSelect></Fld>
          <Fld label="From (UN/LOCODE)"><Input list="portal-places" value={f.origin} onChange={(e) => set("origin", e.target.value.toUpperCase())} /></Fld>
          <Fld label="To (UN/LOCODE)"><Input list="portal-places" value={f.destination} onChange={(e) => set("destination", e.target.value.toUpperCase())} /></Fld>
          <Fld label="Commodity"><Input value={f.commodity} onChange={(e) => set("commodity", e.target.value)} /></Fld>
          <Fld label="HS code (if known)"><Input inputMode="numeric" value={f.hs_code} onChange={(e) => set("hs_code", e.target.value.replace(/\D/g, "").slice(0, 8))} /></Fld>
          <Fld label="Packages"><Input type="number" value={f.packages} onChange={(e) => set("packages", Number(e.target.value))} /></Fld>
          <Fld label="Gross weight (kg)"><Input type="number" value={f.gross_weight_kg} onChange={(e) => set("gross_weight_kg", Number(e.target.value))} /></Fld>
          <Fld label="Volume (CBM)"><Input type="number" value={f.volume_cbm} onChange={(e) => set("volume_cbm", Number(e.target.value))} /></Fld>
          <Fld label="Cargo value (USD)"><Input type="number" value={f.cargo_value_usd} onChange={(e) => set("cargo_value_usd", Number(e.target.value))} /></Fld>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>Cancel</Button>
          <Button
            disabled={!f.commodity.trim()}
            onClick={async () => {
              const ok = await run((p) => createInquiry({ customer_id: party?.id ?? null, lead_name: null, branch_id: party?.branch_id ?? reference.branches[0].id, direction: f.direction, mode: f.mode, incoterm: f.incoterm, origin: f.origin, destination: f.destination, commodity: f.commodity, hs_code: f.hs_code, packages: f.packages, gross_weight_kg: f.gross_weight_kg, net_weight_kg: f.gross_weight_kg * 0.95, volume_cbm: f.volume_cbm, containers: f.mode === "SEA_FCL" ? [{ type: "40HC", count: f.containers }] : [], warehousing: false, bonded: false, cargo_value_usd: f.cargo_value_usd }, p).error, "Quote request sent")
              if (ok) onOpenChange(false)
            }}
          >
            <SendIcon /> Send request
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

/* ---------------- overseas agent ---------------- */

function AgentHome() {
  const db = useDB()
  const run = useRun()
  const jobs = useMemo(() => db.jobs.filter((j) => j.direction === "IMPORT" && j.origin.startsWith("CN") && j.status === "ACTIVE"), [db.jobs])
  const [msg, setMsg] = useState<Record<string, string>>({})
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
            <li key={j.id} className="flex flex-wrap items-center gap-2 py-2 text-sm">
              <Mono>{j.job_no}</Mono>
              <Input className="min-w-64 flex-1" placeholder="e.g. Sailed 01 Dec on MV …, OBL couriered DHL 1234" value={msg[j.id] ?? ""} onChange={(e) => setMsg({ ...msg, [j.id]: e.target.value })} />
              <Button size="sm" disabled={!msg[j.id]?.trim()} onClick={async () => { if (await run((p) => postPreAlert(j.id, msg[j.id], p), "Pre-alert sent")) setMsg({ ...msg, [j.id]: "" }) }}><SendIcon /> Send</Button>
            </li>
          ))}
        </ul>
      </Section>
    </div>
  )
}

/* ---------------- hired transport vendor ---------------- */

function VendorHome() {
  const db = useDB()
  const ix = useIndex()
  const run = useRun()
  const { perms } = useSession()
  const party = perms?.user.party_id
  const bills = db.vendor_bills.filter((b) => b.vendor_id === party)
  const billed = new Set(bills.flatMap((b) => b.trip_ids))
  const trips = db.trips.filter((t) => billed.has(t.id) || ix.vehicle.get(t.vehicle_id ?? "")?.vendor_id === party)
  const unbilled = trips.filter((t) => !billed.has(t.id) && t.status === "DELIVERED")
  const [sel, setSel] = useState<string[]>([])
  const [ref, setRef] = useState("")
  const [amt, setAmt] = useState("")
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
          <div className="space-y-2">
            {unbilled.map((t) => (
              <label key={t.id} className="flex items-center gap-2 text-sm"><Checkbox checked={sel.includes(t.id)} onCheckedChange={(v) => setSel((s) => (v ? [...s, t.id] : s.filter((x) => x !== t.id)))} /><Mono>{t.trip_no}</Mono><span className="text-xs text-muted-foreground">{t.route} · delivered {fmtDate(t.delivered_at)}</span></label>
            ))}
            <div className="flex flex-wrap gap-2">
              <Input className="w-48" placeholder="Your bill no." value={ref} onChange={(e) => setRef(e.target.value)} />
              <Input className="w-40" inputMode="numeric" placeholder="Amount (BDT)" value={amt} onChange={(e) => setAmt(e.target.value.replace(/\D/g, ""))} />
              <Button onClick={async () => { if (await run((p) => submitVendorBill({ tripIds: sel, vendorRef: ref, amount: Number(amt) }, p), "Bill submitted")) { setSel([]); setRef(""); setAmt("") } }}>Submit bill</Button>
            </div>
          </div>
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
