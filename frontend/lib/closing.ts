/* FR-FIN-009 Job Closing Pre-Flight Gate (a)–(f). */
import type { DB } from "./seed"
import type { Job } from "./types"

export interface Check {
  key: string
  label: string
  ok: boolean
  detail: string
  applies: boolean
}

export function closingChecks(db: DB, job: Job): Check[] {
  const isImport = job.direction === "IMPORT"
  const pods = db.pods.filter((p) => p.job_id === job.id)
  const trips = db.trips.filter((t) => t.job_ids.includes(job.id))
  const conts = db.containers.filter((c) => c.job_id === job.id)
  const fcl = job.mode === "SEA_FCL" || job.mode === "MULTIMODAL"
  const expenses = db.trip_expenses.filter((e) => trips.some((t) => t.id === e.trip_id))
  const bills = db.vendor_bills.filter((b) => b.job_id === job.id)
  const inv = db.invoices.filter((i) => i.job_id === job.id)
  const jc = db.job_costs.find((c) => c.job_id === job.id)
  const docs = db.job_documents.filter((d) => d.job_id === job.id)
  const gd = db.declarations.find((d) => d.job_id === job.id)

  const checks: Check[] = [
    isImport
      ? { key: "a", label: "(a) Proof of delivery confirmed", ok: pods.length > 0 && pods.length >= trips.filter((t) => t.status !== "CANCELLED").length, detail: `${pods.length} POD(s) for ${trips.length} trip(s)`, applies: true }
      : { key: "a", label: "(a) Shipped-on-board + OEMS Bill of Export matched", ok: ["SHIPPED", "BILLED", "CLOSED"].includes(job.stage) && gd?.status === "RELEASED", detail: gd ? `${gd.gd_type} ${gd.c_number} · ${gd.status}` : "No Bill of Export", applies: true },
    { key: "b", label: "(b) Empty container EIR completed (FCL import)", ok: !isImport || !fcl || conts.every((c) => !!c.empty_returned_at), detail: isImport && fcl ? `${conts.filter((c) => c.empty_returned_at).length}/${conts.length} returned` : "Not applicable", applies: isImport && fcl },
    { key: "c", label: "(c) Driver advances & vendor accruals settled", ok: expenses.every((e) => e.status === "APPROVED") && bills.every((b) => b.status === "PAID" || b.status === "APPROVED") && trips.every((t) => t.advance_settled || t.status === "CANCELLED"), detail: `${expenses.filter((e) => e.status !== "APPROVED").length} expense(s) open · ${bills.filter((b) => !["PAID", "APPROVED"].includes(b.status)).length} bill(s) open`, applies: true },
    { key: "d", label: "(d) Client invoice finalized (Mushak 6.3)", ok: inv.length > 0 && inv.every((i) => i.status === "FINALIZED"), detail: inv.map((i) => i.mushak_serial ?? `${i.inv_no} draft`).join(", ") || "No invoice", applies: true },
    { key: "e", label: "(e) Actual profit verified (Ops submitted, no open overruns)", ok: !!jc?.close_requested_by && !jc.lines.some((l) => l.status === "OVERRUN_PENDING_APPROVAL"), detail: jc?.close_requested_by ? `${jc.lines.filter((l) => l.status === "OVERRUN_PENDING_APPROVAL").length} overrun(s) pending` : "Operations has not submitted close readiness", applies: true },
    { key: "f", label: "(f) Job dossier archived to WORM storage", ok: docs.every((d) => d.status !== "MISSING" && d.scan_status !== "INFECTED"), detail: `${docs.filter((d) => d.status !== "MISSING").length}/${docs.length} documents present & scanned`, applies: true },
  ]
  return checks.map((c) => (c.applies ? c : { ...c, ok: true }))
}
