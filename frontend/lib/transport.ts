"use client"

/* Module 5 domain logic: dispatch eligibility (vehicle documents, driver
 * licence, overlap), trip lifecycle, POD and container empty return
 * (FR-TRN-001…008). */
import { getDB, mutate, newId, nowISO } from "./store"
import type { DB } from "./seed"
import type { EffectivePermissions } from "./rbac"
import type { Container, EmptyReturn, Employee, Pod, Trip, Vehicle } from "./types"
import type { Problem } from "./workflow"

const problem = (status: number, title: string, detail: string, code: string): Problem => ({ status, title, detail, code })
const needCap = (p: EffectivePermissions, cap: string) => (p.capabilities.includes(cap) ? null : problem(403, "Forbidden", `Missing capability ${cap}.`, "RBAC_CAPABILITY_MISSING"))

export const VEHICLE_DOCS = [
  ["brta_fitness_expiry", "BRTA fitness"],
  ["tax_token_expiry", "Tax token"],
  ["route_permit_expiry", "Route permit"],
  ["insurance_expiry", "Insurance"],
] as const

/** Reasons a vehicle can't take a trip on `day` (empty = eligible). FR-TRN-002. */
export function vehicleBlocks(v: Vehicle, day: string) {
  const out: string[] = []
  if (v.status === "IN_MAINTENANCE") out.push("In maintenance")
  for (const [k, label] of VEHICLE_DOCS) if (v[k] < day) out.push(`${label} expired ${v[k]}`)
  if (v.odometer_km >= v.next_service_km) out.push("Service overdue")
  return out
}

export function driverBlocks(e: Employee, day: string) {
  const out: string[] = []
  if (e.status !== "ACTIVE") out.push("Not active")
  if (!e.licence_expiry || e.licence_expiry < day) out.push(`Licence expired ${e.licence_expiry ?? ""}`.trim())
  return out
}

const overlaps = (a: Trip, b: Trip) => a.id !== b.id && b.status !== "CANCELLED" && b.status !== "DELIVERED" && a.scheduled_start < b.scheduled_end && b.scheduled_start < a.scheduled_end

/** Trips that would double-book the same vehicle or driver. */
export function conflicts(db: DB, trip: Trip, vehicleId: string | null, driverId: string | null) {
  return db.trips.filter((t) => overlaps(trip, t) && ((vehicleId && t.vehicle_id === vehicleId) || (driverId && t.driver_id === driverId)))
}

export function dispatchTrip(tripId: string, vehicleId: string, driverId: string, p: EffectivePermissions) {
  const err = needCap(p, "transport.trip.manage")
  if (err) return err
  const db = getDB()
  const trip = db.trips.find((t) => t.id === tripId)!
  if (trip.status !== "PLANNED") return problem(409, "Already dispatched", "Only planned trips can be dispatched.", "STATE_INVALID")
  const v = db.vehicles.find((x) => x.id === vehicleId)
  const e = db.employees.find((x) => x.id === driverId)
  if (!v || !e) return problem(422, "Assign a vehicle and a driver", "Both are required to dispatch.", "VALIDATION")
  const day = trip.scheduled_start.slice(0, 10)
  const vb = vehicleBlocks(v, day)
  if (vb.length) return problem(409, `${v.reg_no} can’t be dispatched`, `${vb.join("; ")} (FR-TRN-002).`, "VEHICLE_BLOCKED")
  const db2 = driverBlocks(e, day)
  if (db2.length) return problem(409, `${e.name} can’t drive`, `${db2.join("; ")}.`, "DRIVER_BLOCKED")
  const c = conflicts(db, trip, vehicleId, driverId)
  if (c.length) return problem(409, "Schedule conflict", `Overlaps ${c.map((t) => t.trip_no).join(", ")}.`, "TRIP_OVERLAP")
  const challan = `CH-2026-${String(7000 + db.trips.filter((t) => t.challan_no).length + 1)}`
  mutate((d) => {
    const t = d.trips.find((x) => x.id === tripId)!
    t.vehicle_id = vehicleId
    t.driver_id = driverId
    t.status = "DISPATCHED"
    t.challan_no = t.challan_no ?? challan
    for (const jid of t.job_ids) {
      const j = d.jobs.find((x) => x.id === jid)!
      if (j.stage === "RELEASED") {
        j.stage = "IN_DELIVERY"
        j.step = 18
      }
    }
  }, { actor_id: p.user.id, action: "TRANSPORT.TRIP.DISPATCH", entity: "transport.trips", entity_ref: trip.trip_no, after: { vehicle: v.reg_no, driver: e.name } })
  return null
}

export function rejectTripExpense(expenseId: string, p: EffectivePermissions) {
  const err = needCap(p, "transport.expense.approve")
  if (err) return err
  const x = getDB().trip_expenses.find((e) => e.id === expenseId)!
  mutate((d) => {
    const e = d.trip_expenses.find((y) => y.id === expenseId)!
    e.status = "REJECTED"
    e.approved_by = p.user.id
  }, { actor_id: p.user.id, action: "TRANSPORT.EXPENSE.REJECT", entity: "transport.trip_expenses", entity_ref: x.id })
  return null
}

/** FR-TRN-005: e-POD with recipient, signature, photos and geotag. Also used by the field app. */
export function capturePod(
  tripId: string,
  input: Pick<Pod, "recipient_name" | "recipient_id" | "condition" | "remarks" | "photo_count" | "signed"> & { lat?: number; lng?: number; offline?: boolean; clientId?: string },
  p: EffectivePermissions,
) {
  const err = p.capabilities.includes("transport.pod.capture") || p.capabilities.includes("field.pod") ? null : problem(403, "Forbidden", "Missing transport.pod.capture.", "RBAC_CAPABILITY_MISSING")
  if (err) return err
  const db = getDB()
  const trip = db.trips.find((t) => t.id === tripId)!
  if (input.clientId && db.audit_events.some((e) => e.correlation_id === input.clientId)) return null // idempotent replay from the offline queue
  if (db.pods.some((x) => x.trip_id === tripId)) return problem(409, "POD already captured", "This trip already has a proof of delivery.", "IDEMPOTENCY_CONFLICT")
  if (!input.signed) return problem(422, "Signature required", "The consignee must sign on the device.", "VALIDATION")
  if (input.photo_count < 1) return problem(422, "Photo required", "Attach at least one photo of the delivered cargo.", "VALIDATION")
  if (input.condition !== "GOOD" && !input.remarks?.trim()) return problem(422, "Describe the exception", "Remarks are required when cargo isn’t in good condition.", "VALIDATION")
  const now = nowISO()
  mutate((d) => {
    for (const jid of trip.job_ids) {
      d.pods.push({ id: newId(), trip_id: tripId, job_id: jid, recipient_name: input.recipient_name, recipient_id: input.recipient_id, signed: input.signed, arrival_at: now, unloaded_at: now, lat: input.lat ?? 23.99, lng: input.lng ?? 90.42, condition: input.condition, remarks: input.remarks, photo_count: input.photo_count, on_time: now <= trip.agreed_eta, captured_offline: !!input.offline })
      const j = d.jobs.find((x) => x.id === jid)!
      if (j.stage === "IN_DELIVERY" || j.stage === "RELEASED") {
        j.stage = "DELIVERED"
        j.step = 21
      }
    }
    const t = d.trips.find((x) => x.id === tripId)!
    t.status = "DELIVERED"
    t.delivered_at = now
    // FCL: the empty now has to go back to the line's depot (Step 22).
    for (const cn of t.container_nos) {
      const c = d.containers.find((x) => x.container_no === cn)
      if (c && !c.empty_returned_at && !d.empty_returns.some((r) => r.container_no === cn)) d.empty_returns.push(emptyReturnFor(c))
    }
  }, { actor_id: p.user.id, action: "TRANSPORT.POD.CAPTURE", entity: "transport.pods", entity_ref: trip.trip_no, after: { condition: input.condition, offline: !!input.offline }, correlation_id: input.clientId })
  return null
}

/** FR-TRN-007: EIR at the depot stops the line detention clock and starts the deposit refund. */
/** A HELD empty-return record for a delivered container. */
export const emptyReturnFor = (c: Container): EmptyReturn => ({ id: newId(), job_id: c.job_id, container_no: c.container_no, depot: null, eir_no: null, returned_at: null, deposit_bdt: c.deposit_bdt, deposit_status: "HELD", deduction_bdt: 0 })

/** Containers delivered to the consignee whose empty is still out but has no return record yet (older data). */
export function emptiesWithoutRecord(db: DB) {
  const delivered = new Set(db.trips.filter((t) => t.status === "DELIVERED").flatMap((t) => t.container_nos))
  return db.containers.filter((c) => delivered.has(c.container_no) && !c.empty_returned_at && !db.empty_returns.some((r) => r.container_no === c.container_no)).map((c) => ({ ...emptyReturnFor(c), id: `new:${c.container_no}` }))
}

/** `id` is an empty-return id, or `new:<container_no>` for a delivered container that has no record yet. */
export function recordEmptyReturn(id: string, depot: string, eir: string, p: EffectivePermissions) {
  const err = needCap(p, "transport.empty_return.manage")
  if (err) return err
  if (!eir.trim()) return problem(422, "EIR number required", "Enter the Equipment Interchange Receipt number.", "VALIDATION")
  const db = getDB()
  const fresh = id.startsWith("new:") ? db.containers.find((c) => c.container_no === id.slice(4)) : null
  const r = fresh ? emptyReturnFor(fresh) : db.empty_returns.find((x) => x.id === id)
  if (!r) return problem(404, "Not found", "That container return no longer exists.", "NOT_FOUND")
  const now = nowISO()
  mutate((d) => {
    if (fresh) d.empty_returns.push(r)
    const x = d.empty_returns.find((y) => y.id === r.id)!
    x.returned_at = now
    x.depot = depot
    x.eir_no = eir
    x.deposit_status = "REFUND_PENDING"
    const c = d.containers.find((y) => y.container_no === x.container_no)
    if (c) {
      c.empty_returned_at = now
      c.depot = depot
      c.status = "EMPTY_RETURNED"
    }
  }, { actor_id: p.user.id, action: "TRANSPORT.EMPTY_RETURN", entity: "transport.empty_returns", entity_ref: r.container_no, after: { eir } })
  return null
}

export function settleDeposit(id: string, deduction: number, p: EffectivePermissions) {
  const err = needCap(p, "transport.empty_return.manage")
  if (err) return err
  const r = getDB().empty_returns.find((x) => x.id === id)!
  if (r.deposit_status !== "REFUND_PENDING") return problem(409, "Not pending", "Record the empty return first.", "STATE_INVALID")
  if (deduction < 0 || deduction > r.deposit_bdt) return problem(422, "Invalid deduction", "Deduction must be between 0 and the deposit.", "VALIDATION")
  mutate((d) => {
    const x = d.empty_returns.find((y) => y.id === id)!
    x.deduction_bdt = deduction
    x.deposit_status = deduction > 0 ? "DEDUCTED" : "REFUNDED"
  }, { actor_id: p.user.id, action: "TRANSPORT.DEPOSIT.SETTLE", entity: "transport.empty_returns", entity_ref: r.container_no, after: { deduction } })
  return null
}

export const EXPENSE_CATEGORIES = ["FUEL", "TOLL", "LABOR", "MISC"] as const

/** FR-TRN-004: driver submits an en-route expense with a mandatory voucher photo (MISC excepted). */
export function submitTripExpense(input: { tripId: string; category: string; amount: number; photo: boolean; note: string; clientId?: string }, p: EffectivePermissions) {
  const err = p.capabilities.includes("transport.expense.submit") || p.capabilities.includes("field.trip_expense") ? null : problem(403, "Forbidden", "Missing transport.expense.submit.", "RBAC_CAPABILITY_MISSING")
  if (err) return err
  const db = getDB()
  if (input.clientId && db.audit_events.some((e) => e.correlation_id === input.clientId)) return null
  if (!(input.amount > 0)) return problem(422, "Amount required", "Enter the amount paid.", "VALIDATION")
  if (!input.photo && input.category !== "MISC") return problem(422, "Voucher photo required", "Photograph the receipt (FR-TRN-004).", "VOUCHER_REQUIRED")
  const trip = db.trips.find((t) => t.id === input.tripId)!
  mutate((d) => {
    d.trip_expenses.unshift({ id: newId(), trip_id: input.tripId, category: input.category, amount_bdt: input.amount, voucher_photo: input.photo, note: input.note.trim() || null, submitted_by: p.user.id, submitted_at: nowISO(), status: "SUBMITTED", approved_by: null })
  }, { actor_id: p.user.id, action: "TRANSPORT.EXPENSE.SUBMIT", entity: "transport.trip_expenses", entity_ref: trip.trip_no, after: { category: input.category, amount: input.amount }, correlation_id: input.clientId })
  return null
}

/** Driver status updates from the field app (start trip / check-in). */
export function startTrip(tripId: string, p: EffectivePermissions) {
  if (!p.capabilities.includes("field.pod")) return problem(403, "Forbidden", "Field app only.", "RBAC_CAPABILITY_MISSING")
  const t = getDB().trips.find((x) => x.id === tripId)!
  if (t.status !== "DISPATCHED") return problem(409, "Not dispatched", "Only dispatched trips can be started.", "STATE_INVALID")
  mutate((d) => {
    const x = d.trips.find((y) => y.id === tripId)!
    x.status = "IN_TRANSIT"
    x.checkins.push({ at: nowISO(), location: x.from, lat: 22.33, lng: 91.81 })
  }, { actor_id: p.user.id, action: "TRANSPORT.TRIP.START", entity: "transport.trips", entity_ref: t.trip_no })
  return null
}

export interface PlanTripInput {
  container_nos: string[]
  from: string
  to: string
  load_type: Trip["load_type"]
  scheduled_start: string
  scheduled_end: string
  agreed_eta: string
  packages: number
  gross_kg: number
  driver_advance_bdt: number
}

/** Step 17: plan a delivery trip for a released job. Vehicle and driver are assigned when it is dispatched. */
export function planTrip(jobId: string, f: PlanTripInput, p: EffectivePermissions) {
  const err = needCap(p, "transport.trip.manage")
  if (err) return err
  const db = getDB()
  const job = db.jobs.find((j) => j.id === jobId)
  if (!job) return problem(404, "Job not found", "The job no longer exists.", "NOT_FOUND")
  if (job.stage !== "RELEASED" && job.stage !== "IN_DELIVERY") return problem(409, "Not released", "Plan transport after customs release and the gate pass.", "STATE_INVALID")
  const busy = new Set(db.trips.filter((t) => t.status !== "CANCELLED").flatMap((t) => t.container_nos))
  const taken = f.container_nos.find((c) => busy.has(c))
  if (taken) return problem(409, "Container already on a trip", `${taken} is already planned on another trip.`, "DUPLICATE")
  const iso = (v: string) => new Date(v).toISOString()
  const start = iso(f.scheduled_start), end = iso(f.scheduled_end), eta = iso(f.agreed_eta)
  if (end <= start) return problem(422, "Check the schedule", "The trip must end after it starts.", "VALIDATION")
  if (eta < start) return problem(422, "Check the ETA", "The agreed ETA can’t be before the start.", "VALIDATION")
  const n = Math.max(0, ...db.trips.map((t) => Number(t.trip_no.slice(-4)) || 0)) + 1
  const gp = db.gate_passes.find((g) => g.job_id === jobId && f.container_nos.some((c) => g.container_nos.includes(c))) ?? db.gate_passes.find((g) => g.job_id === jobId)
  const seal = db.containers.find((c) => c.container_no === f.container_nos[0])?.seal_no ?? null
  const trip_no = `TRP-2026-${String(n).padStart(4, "0")}`
  mutate((d) => {
    d.trips.unshift({
      id: newId(), trip_no, job_ids: [jobId], container_nos: f.container_nos, vehicle_id: null, driver_id: null,
      from: f.from, to: f.to, route: `${f.from} → ${f.to}`, load_type: f.load_type,
      scheduled_start: start, scheduled_end: end, agreed_eta: eta, status: "PLANNED", challan_no: null, gate_pass_no: gp?.gp_no ?? null,
      seal_no: seal, packages: f.packages, gross_kg: f.gross_kg, driver_advance_bdt: f.driver_advance_bdt, advance_settled: false,
      alerts: [], checkins: [], delivered_at: null,
    })
  }, { actor_id: p.user.id, action: "TRANSPORT.TRIP.PLAN", entity: "transport.trips", entity_ref: trip_no, after: { job: job.job_no, containers: f.container_nos } })
  return null
}
