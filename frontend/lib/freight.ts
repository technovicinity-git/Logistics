"use client"

/* Module 3 actions: pre-arrival fund requisition (FR-FRT-006) and booking confirmation. */
import { getDB, mutate, nowISO } from "./store"
import type { EffectivePermissions } from "./rbac"
import type { Problem } from "./workflow"
import type { TrackingEvent } from "./types"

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
    d.tracking_events.push({ id: crypto.randomUUID(), job_id: x.job_id, container_no: null, event_type: "SHIPMENT", code: "CONF", description: `Booking ${x.booking_ref} confirmed${x.vessel ? ` on ${x.vessel} ${x.voyage ?? ""}`.trimEnd() : x.flight_no ? ` on ${x.flight_no}` : ""}`, location: x.pol, event_time: nowISO(), source: "MANUAL" })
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

/* ---------------- Steps 8–10: stuffing, departure, arrival ---------------- */

export interface StuffedContainer { container_no: string; type: string; seal_no: string; gross_kg: number }

const isSea = (mode: string) => mode === "SEA_FCL" || mode === "SEA_LCL" || mode === "MULTIMODAL"

/** Step 8: containers stuffed and sealed, VGM given (sea). Air/land just confirm the cargo is handed over. */
export function recordStuffing(jobId: string, containers: StuffedContainer[], p: EffectivePermissions) {
  const err = needCap(p, "freight.booking.manage")
  if (err) return err
  const db = getDB()
  const job = db.jobs.find((j) => j.id === jobId)!
  const b = db.bookings.find((x) => x.job_id === jobId)
  if (job.stage !== "BOOKED" || b?.status !== "CONFIRMED") return problem(409, "Booking not confirmed", "Confirm the carrier booking before recording stuffing.", "STATE_INVALID")
  if (isSea(job.mode) && !containers.length) return problem(422, "No containers", "Add at least one container.", "VALIDATION")
  const taken = new Set(db.containers.map((c) => c.container_no))
  const dup = containers.find((c) => taken.has(c.container_no))
  if (dup) return problem(409, "Container already used", `${dup.container_no} is already on another job.`, "DUPLICATE")
  mutate((d) => {
    for (const c of containers) d.tracking_events.push({ id: crypto.randomUUID(), job_id: jobId, container_no: c.container_no, event_type: "EQUIPMENT", code: "LOAD", description: `Stuffed & sealed (${c.seal_no}), VGM ${c.gross_kg.toLocaleString("en-IN")} kg`, location: b.pol, event_time: nowISO(), source: "MANUAL" })
    if (!containers.length) d.tracking_events.push({ id: crypto.randomUUID(), job_id: jobId, container_no: null, event_type: "SHIPMENT", code: "RCVD", description: "Cargo handed over to carrier", location: b.pol, event_time: nowISO(), source: "MANUAL" })
    for (const c of containers) d.containers.push({ ...c, job_id: jobId, carrier_id: b.carrier_id, port_code: job.port_code, landed_at: null, gate_out_at: null, empty_returned_at: null, depot: null, status: "BOOKED", negotiated_free_days: null, line_free_days: b.free_days ?? 4, deposit_bdt: c.type.startsWith("40") ? 40000 : 25000 })
    const j = d.jobs.find((x) => x.id === jobId)!
    j.stage = "STUFFED"
    j.step = 8
  }, { actor_id: p.user.id, action: "FREIGHT.STUFFING.RECORD", entity: "freight.containers", entity_ref: job.job_no, after: { containers: containers.map((c) => c.container_no) } })
  return null
}

/** Step 9 (import): vessel/flight departed and the B/L or AWB is issued. Opens the arrival notice for pre-arrival funds. */
export function confirmDeparture(jobId: string, f: { master_no: string; house_no: string; departed_at: string }, p: EffectivePermissions) {
  const err = needCap(p, "freight.booking.manage")
  if (err) return err
  const db = getDB()
  const job = db.jobs.find((j) => j.id === jobId)!
  const b = db.bookings.find((x) => x.job_id === jobId)!
  if (job.stage !== "STUFFED") return problem(409, "Not stuffed", "Record stuffing before departure.", "STATE_INVALID")
  if (job.direction !== "IMPORT") return problem(409, "Export job", "For exports the cargo leaves after customs release (Customs tab).", "STATE_INVALID")
  const at = new Date(f.departed_at).toISOString()
  if (at > nowISO()) return problem(422, "Check the time", "Departure can’t be in the future.", "VALIDATION")
  const air = job.mode === "AIR"
  const fx = db.fx_rates.find((r) => r.currency === "USD" && r.type === "CUSTOMS" && !r.valid_to)?.rate_bdt ?? 122
  const cif = (job.cargo_value_usd + job.freight_usd + job.insurance_usd) * fx
  const duty = Math.round(cif * 0.35)
  mutate((d) => {
    const x = d.bookings.find((y) => y.id === b.id)!
    x.status = "SAILED"
    x.etd = at
    if (air) { x.mawb_no = f.master_no; x.hawb_no = f.house_no || null } else { x.mbl_no = f.master_no; x.hbl_no = f.house_no || null }
    const j = d.jobs.find((y) => y.id === jobId)!
    j.stage = "IN_TRANSIT"
    j.step = 9
    j.transport_doc_no = f.house_no || f.master_no
    j.etd = at
    j.eta = x.eta
    d.tracking_events.push({ id: crypto.randomUUID(), job_id: jobId, container_no: null, event_type: "TRANSPORT", code: "DEPA", description: air ? `Departed on ${x.flight_no ?? "flight"}` : `Vessel ${x.vessel ?? ""} departed`.trim(), location: x.pol, event_time: at, source: "MANUAL" })
    if (!d.arrival_notices.some((a) => a.job_id === jobId))
      d.arrival_notices.push({
        id: crypto.randomUUID(), job_id: jobId, received_at: null, igm_no: null, igm_line: null, igm_packages: null, bl_packages: job.packages,
        consignee_bin_match: null, igm_amendment_needed: false,
        do_checklist: ["Original B/L or bank-endorsed copy", "Carrier local charges paid", "Container deposit / guarantee", "Authority letter from consignee"],
        prearrival_fund: { duty_est_bdt: duty, do_charges_bdt: 13800, terminal_charges_bdt: 16500, total_bdt: duty + 13800 + 16500, status: "NOT_REQUESTED", requested_at: null },
      })
  }, { actor_id: p.user.id, action: "FREIGHT.DEPARTURE.CONFIRM", entity: "freight.bookings", entity_ref: job.job_no, after: { master_no: f.master_no, house_no: f.house_no || null } })
  return null
}

/** Step 10 (import): vessel berthed / flight landed, IGM received. Starts the 5-day GD clock and the free-time clocks. */
export function recordArrival(jobId: string, f: { arrived_at: string; igm_no: string; igm_line: number; igm_packages: number }, p: EffectivePermissions) {
  const err = needCap(p, "freight.booking.manage")
  if (err) return err
  const db = getDB()
  const job = db.jobs.find((j) => j.id === jobId)!
  if (job.stage !== "IN_TRANSIT") return problem(409, "Not in transit", "Confirm departure first.", "STATE_INVALID")
  const at = new Date(f.arrived_at).toISOString()
  if (at > nowISO()) return problem(422, "Check the time", "Arrival can’t be in the future.", "VALIDATION")
  if (job.etd && at <= job.etd) return problem(422, "Check the time", "Arrival must be after departure.", "VALIDATION")
  mutate((d) => {
    const b = d.bookings.find((y) => y.job_id === jobId)!
    b.status = "ARRIVED"
    b.eta = at
    const j = d.jobs.find((y) => y.id === jobId)!
    j.stage = "ARRIVED"
    j.step = 10
    j.landed_at = at
    for (const c of d.containers) if (c.job_id === jobId) { c.landed_at = at; c.status = "LANDED" }
    const a = d.arrival_notices.find((y) => y.job_id === jobId)!
    a.received_at = at
    a.igm_no = f.igm_no
    a.igm_line = f.igm_line
    a.igm_packages = f.igm_packages
    a.consignee_bin_match = true
    a.igm_amendment_needed = f.igm_packages !== a.bl_packages
    d.tracking_events.push({ id: crypto.randomUUID(), job_id: jobId, container_no: null, event_type: "TRANSPORT", code: "ARRI", description: job.mode === "AIR" ? "Arrived destination" : `Vessel ${b.vessel ?? ""} berthed`.trim(), location: b.pod, event_time: at, source: "MANUAL" })
  }, { actor_id: p.user.id, action: "FREIGHT.ARRIVAL.RECORD", entity: "freight.arrival_notices", entity_ref: job.job_no, after: { igm_no: f.igm_no, igm_packages: f.igm_packages } })
  return null
}

/* ---------------- Manual tracking milestone (FR-FRT-005) ---------------- */

export interface MilestoneInput {
  event_type: TrackingEvent["event_type"]
  code: string
  description: string
  location: string
  event_time: string
  container_no: string
  /** Revised ETA (datetime-local), pushed to the job and the customer portal. */
  new_eta: string
}

export function addMilestone(jobId: string, f: MilestoneInput, p: EffectivePermissions) {
  const err = needCap(p, "freight.booking.manage")
  if (err) return err
  const db = getDB()
  const job = db.jobs.find((j) => j.id === jobId)
  if (!job) return problem(404, "Job not found", "The job no longer exists.", "NOT_FOUND")
  if (!db.bookings.some((b) => b.job_id === jobId)) return problem(409, "No booking", "Book the shipment before adding milestones.", "STATE_INVALID")
  const at = new Date(f.event_time).toISOString()
  if (at > nowISO()) return problem(422, "Check the time", "A milestone can’t be in the future.", "VALIDATION")
  if (f.container_no && !db.containers.some((c) => c.job_id === jobId && c.container_no === f.container_no)) return problem(422, "Unknown container", "That container isn’t on this job.", "VALIDATION")
  const eta = f.new_eta ? new Date(f.new_eta).toISOString() : null
  mutate((d) => {
    d.tracking_events.push({ id: crypto.randomUUID(), job_id: jobId, container_no: f.container_no || null, event_type: f.event_type, code: f.code, description: f.description, location: f.location, event_time: at, source: "MANUAL" })
    if (eta) {
      d.jobs.find((j) => j.id === jobId)!.eta = eta
      d.bookings.find((b) => b.job_id === jobId)!.eta = eta
    }
  }, { actor_id: p.user.id, action: "FREIGHT.TRACKING.MILESTONE", entity: "freight.tracking_events", entity_ref: job.job_no, after: { code: f.code, eta } })
  return null
}
