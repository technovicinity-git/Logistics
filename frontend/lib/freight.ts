"use client"

/* Module 3 actions: pre-arrival fund requisition (FR-FRT-006) and booking confirmation. */
import { getDB, mutate, nowISO } from "./store"
import type { EffectivePermissions } from "./rbac"
import type { Problem } from "./workflow"

const problem = (status: number, title: string, detail: string, code: string): Problem => ({ status, title, detail, code })
const needCap = (p: EffectivePermissions, cap: string) => (p.capabilities.includes(cap) ? null : problem(403, "Forbidden", `Missing capability ${cap}.`, "RBAC_CAPABILITY_MISSING"))

export function requestPrearrivalFunds(arrivalId: string, p: EffectivePermissions) {
  const err = needCap(p, "freight.prearrival.request")
  if (err) return err
  const a = getDB().arrival_notices.find((x) => x.id === arrivalId)!
  if (a.prearrival_fund.status !== "NOT_REQUESTED") return problem(409, "Already requested", "A fund requisition is already open for this arrival.", "IDEMPOTENCY_CONFLICT")
  const job = getDB().jobs.find((j) => j.id === a.job_id)!
  mutate((d) => {
    const x = d.arrival_notices.find((y) => y.id === arrivalId)!
    x.prearrival_fund.status = "REQUESTED"
    x.prearrival_fund.requested_at = nowISO()
  }, { actor_id: p.user.id, action: "FREIGHT.PREARRIVAL.REQUEST", entity: "freight.arrival_notices", entity_ref: job.job_no, after: { total_bdt: a.prearrival_fund.total_bdt } })
  return null
}

export function confirmFundsReceived(arrivalId: string, p: EffectivePermissions) {
  const err = needCap(p, "finance.receipt.create")
  if (err) return err
  const db = getDB()
  const a = db.arrival_notices.find((x) => x.id === arrivalId)!
  if (a.prearrival_fund.status !== "REQUESTED") return problem(409, "Not requested", "Funds must be requested before they can be received.", "STATE_INVALID")
  const job = db.jobs.find((j) => j.id === a.job_id)!
  const n = Math.max(...db.money_receipts.map((r) => Number(r.mr_no.slice(-4)))) + 1
  mutate((d) => {
    d.arrival_notices.find((y) => y.id === arrivalId)!.prearrival_fund.status = "DEPOSITED"
    d.money_receipts.unshift({ id: crypto.randomUUID(), mr_no: `MR-2026-${String(n).padStart(4, "0")}`, customer_id: job.customer_id, invoice_ids: [], amount_bdt: a.prearrival_fund.total_bdt, method: "BEFTN", reference: `ADV-${job.job_no}`, received_at: nowISO(), vds_certificate: null, tds_certificate: null, created_by: p.user.id, type: "JOB_ADVANCE", job_id: job.id })
  }, { actor_id: p.user.id, action: "FINANCE.RECEIPT.JOB_ADVANCE", entity: "finance.money_receipts", entity_ref: job.job_no })
  return null
}

export function confirmBooking(bookingId: string, p: EffectivePermissions) {
  const err = needCap(p, "freight.booking.manage")
  if (err) return err
  const b = getDB().bookings.find((x) => x.id === bookingId)!
  if (b.status !== "REQUESTED") return problem(409, "Not pending", "Only requested bookings can be confirmed.", "STATE_INVALID")
  mutate((d) => {
    const x = d.bookings.find((y) => y.id === bookingId)!
    x.status = "CONFIRMED"
    x.booking_ref = x.booking_ref ?? `BK${Math.floor(1e6 + Math.random() * 9e6)}`
    const j = d.jobs.find((y) => y.id === x.job_id)!
    if (j.stage === "DOCS_VERIFIED") {
      j.stage = "BOOKED"
      j.step = 7
    }
  }, { actor_id: p.user.id, action: "FREIGHT.BOOKING.CONFIRM", entity: "freight.bookings", entity_ref: b.booking_ref ?? b.id })
  return null
}

export interface BookingInput {
  carrier_id: string
  vessel: string
  voyage: string
  flight_no: string
  pol: string
  pod: string
  etd: string
  eta: string
  /** Sea only: shipping instruction, VGM and gate-in (CY) cut-offs. */
  cutoffs: { si: string; vgm: string; gate_in: string } | null
  freight_terms: "PREPAID" | "COLLECT"
  free_days: number | null
}

/** Step 7: request space with the carrier. The booking starts as REQUESTED; confirming it moves the job to BOOKED. */
export function requestBooking(jobId: string, f: BookingInput, p: EffectivePermissions) {
  const err = needCap(p, "freight.booking.manage")
  if (err) return err
  const db = getDB()
  const job = db.jobs.find((j) => j.id === jobId)
  if (!job) return problem(404, "Job not found", "The job no longer exists.", "NOT_FOUND")
  if (job.stage !== "DOCS_VERIFIED") return problem(409, "Documents not verified", "Freight can be booked only after the job’s documents are verified.", "STATE_INVALID")
  if (db.bookings.some((b) => b.job_id === jobId)) return problem(409, "Already booked", "This job already has a booking.", "DUPLICATE")
  if (f.eta <= f.etd) return problem(422, "Check dates", "ETA must be after ETD.", "VALIDATION")
  if (f.cutoffs && Object.values(f.cutoffs).some((c) => c >= f.etd)) return problem(422, "Check cut-offs", "Every cut-off must be before ETD.", "VALIDATION")
  const iso = (v: string) => new Date(v).toISOString()
  const id = crypto.randomUUID()
  mutate((d) => {
    d.bookings.unshift({
      id, job_id: jobId, carrier_id: f.carrier_id, booking_ref: null,
      vessel: f.vessel || null, voyage: f.voyage || null, flight_no: f.flight_no || null,
      pol: f.pol, pod: f.pod, etd: iso(f.etd), eta: iso(f.eta),
      cutoffs: f.cutoffs ? { si: iso(f.cutoffs.si), vgm: iso(f.cutoffs.vgm), gate_in: iso(f.cutoffs.gate_in) } : null,
      freight_terms: f.freight_terms, free_days: f.free_days, status: "REQUESTED",
      mbl_no: null, hbl_no: null, mawb_no: null, hawb_no: null, consolidation: null,
    })
    d.jobs.find((j) => j.id === jobId)!.carrier_id = f.carrier_id
  }, { actor_id: p.user.id, action: "FREIGHT.BOOKING.REQUEST", entity: "freight.bookings", entity_ref: job.job_no })
  return null
}
