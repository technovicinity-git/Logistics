"use client"

/* Module 8 domain logic: fleet register upkeep (FR-MIS-002), payroll
 * disbursement and PDPA biometric purge (FR-MIS-003), compliance vault
 * (FR-MIS-004) and feedback CAPA (FR-MIS-005). */
import { getDB, mutate, newId, nowISO } from "./store"
import type { DB } from "./seed"
import { actsAs, type EffectivePermissions } from "./rbac"
import type { User, Vehicle } from "./types"
import type { Problem } from "./workflow"
import { VEHICLE_DOCS } from "./transport"

const problem = (status: number, title: string, detail: string, code: string): Problem => ({ status, title, detail, code })
const needCap = (p: EffectivePermissions, ...caps: string[]) => (caps.some((c) => p.capabilities.includes(c)) ? null : problem(403, "Forbidden", `Missing capability ${caps.join(" or ")}.`, "RBAC_CAPABILITY_MISSING"))
const DAY = 86_400_000

/* ---------------- fleet ---------------- */

/** Renewal alert tier per FR-MIS-002: 30 / 15 / 7 days before expiry. */
export function renewalTier(expiry: string, today: string) {
  const d = Math.round((Date.parse(expiry) - Date.parse(today)) / DAY)
  return { days: d, tier: d < 0 ? ("EXPIRED" as const) : d <= 7 ? ("D7" as const) : d <= 15 ? ("D15" as const) : d <= 30 ? ("D30" as const) : null }
}

/** Fleet-median km/L per vehicle type; a fill more than 15 % below it is an anomaly. */
export function fuelBaseline(db: DB, type: string) {
  const xs = db.vehicles.filter((v) => v.type === type && v.fuel_kmpl).map((v) => v.fuel_kmpl!).sort((a, b) => a - b)
  return xs.length ? xs[Math.floor(xs.length / 2)] : null
}

export function renewVehicleDoc(vehicleId: string, field: (typeof VEHICLE_DOCS)[number][0], until: string, p: EffectivePermissions) {
  const err = needCap(p, "fleet.manage")
  if (err) return err
  const v = getDB().vehicles.find((x) => x.id === vehicleId)!
  if (!until || until <= nowISO().slice(0, 10)) return problem(422, "Invalid expiry", "The new expiry must be in the future.", "VALIDATION")
  mutate((d) => {
    const x = d.vehicles.find((y) => y.id === vehicleId)!
    x[field] = until
    if (x.status === "BLOCKED" && VEHICLE_DOCS.every(([k]) => x[k] >= nowISO().slice(0, 10))) x.status = "AVAILABLE"
  }, { actor_id: p.user.id, action: "FLEET.DOCUMENT.RENEW", entity: "fleet.vehicles", entity_ref: v.reg_no, before: { [field]: v[field] }, after: { [field]: until } })
  return null
}

export function logMaintenance(vehicleId: string, input: { type: string; cost: number; workshop: string; notes: string }, p: EffectivePermissions) {
  const err = needCap(p, "fleet.manage")
  if (err) return err
  const v = getDB().vehicles.find((x) => x.id === vehicleId)!
  if (!(input.cost >= 0) || !input.workshop.trim()) return problem(422, "Workshop and cost required", "", "VALIDATION")
  mutate((d) => {
    d.maintenance_logs.unshift({ id: newId(), vehicle_id: vehicleId, date: nowISO().slice(0, 10), type: input.type, odometer_km: v.odometer_km, cost_bdt: input.cost, workshop: input.workshop.trim(), notes: input.notes.trim() || null })
    const x = d.vehicles.find((y) => y.id === vehicleId)!
    if (input.type === "PREVENTIVE") {
      x.last_service_km = v.odometer_km
      x.next_service_km = v.odometer_km + 10_000
    }
    if (x.status === "IN_MAINTENANCE") x.status = "AVAILABLE"
  }, { actor_id: p.user.id, action: "FLEET.MAINTENANCE.LOG", entity: "fleet.maintenance_logs", entity_ref: v.reg_no, after: input })
  return null
}

export function logFuel(vehicleId: string, litres: number, amount: number, km: number, p: EffectivePermissions) {
  const err = needCap(p, "fleet.manage")
  if (err) return err
  if (!(litres > 0) || !(km > 0)) return problem(422, "Litres and kilometres required", "", "VALIDATION")
  const db = getDB()
  const v = db.vehicles.find((x) => x.id === vehicleId)!
  const kmpl = Math.round((km / litres) * 100) / 100
  const base = fuelBaseline(db, v.type)
  const anomaly = base ? kmpl < base * 0.85 : false
  mutate((d) => {
    d.fuel_logs.unshift({ id: newId(), vehicle_id: vehicleId, date: nowISO().slice(0, 10), litres, amount_bdt: amount, km_since_last: km, kmpl })
    const x = d.vehicles.find((y) => y.id === vehicleId)!
    x.odometer_km += km
    x.fuel_kmpl = kmpl
    x.fuel_anomaly = anomaly
  }, { actor_id: p.user.id, action: "FLEET.FUEL.LOG", entity: "fleet.fuel_logs", entity_ref: v.reg_no, after: { kmpl, anomaly } })
  return anomaly ? ({ status: 202, title: "Fuel anomaly", detail: `${kmpl} km/L is more than 15 % below the ${v.type.toLowerCase().replace("_", " ")} fleet median (${base}).`, code: "FUEL_ANOMALY" } as Problem) : null
}

export const vehicleDocsDue = (v: Vehicle, today: string) => VEHICLE_DOCS.map(([k, label]) => ({ key: k, label, expiry: v[k], ...renewalTier(v[k], today) }))

/* ---------------- HR & payroll ---------------- */

export function disbursePayroll(id: string, p: EffectivePermissions) {
  if (!actsAs(p, "finance_controller", "management")) return problem(403, "Forbidden", "Disbursement is released by the Finance Controller.", "RBAC_CAPABILITY_MISSING")
  const pr = getDB().payroll_runs.find((r) => r.id === id)!
  if (pr.status !== "APPROVED") return problem(409, "Not approved", "Approve the run first (maker-checker).", "STATE_INVALID")
  mutate((d) => {
    const x = d.payroll_runs.find((r) => r.id === id)!
    x.status = "DISBURSED"
    x.disbursed_at = nowISO()
  }, { actor_id: p.user.id, action: "HR.PAYROLL.DISBURSE", entity: "fleet_hr.payroll_runs", entity_ref: pr.period, after: { net: pr.totals.net, bank_file: `PAYROLL-${pr.period}.csv` } })
  return null
}

/** PDPA 2026: termination schedules deletion of the biometric template (purged immediately in the demo). */
export function terminateEmployee(id: string, reason: string, p: EffectivePermissions) {
  const err = needCap(p, "hr.manage")
  if (err) return err
  if (reason.trim().length < 3) return problem(422, "Reason required", "", "VALIDATION")
  const e = getDB().employees.find((x) => x.id === id)!
  if (e.status === "TERMINATED") return problem(409, "Already terminated", "", "STATE_INVALID")
  mutate((d) => {
    const x = d.employees.find((y) => y.id === id)!
    x.status = "TERMINATED"
    x.biometric_enrolled = false
    x.biometric_purge_at = nowISO()
    const u = d.users.find((y) => y.id === x.user_id)
    if (u) u.status = "DISABLED"
  }, { actor_id: p.user.id, action: "HR.EMPLOYEE.TERMINATE", entity: "fleet_hr.employees", entity_ref: e.emp_no, after: { reason, biometric_template: "PURGED", login: e.user_id ? "DISABLED" : null }, reason_code: "PDPA-2026" })
  return null
}

/* ---------------- compliance vault ---------------- */

export function markFiled(id: string, ref: string, p: EffectivePermissions) {
  const err = needCap(p, "compliance.manage", "finance.invoice.finalize")
  if (err) return err
  if (!ref.trim()) return problem(422, "Acknowledgement required", "Enter the portal acknowledgement / submission number.", "VALIDATION")
  const f = getDB().compliance_filings.find((x) => x.id === id)!
  mutate((d) => {
    const x = d.compliance_filings.find((y) => y.id === id)!
    x.filed_at = nowISO()
    x.status = "FILED"
    x.note = `Ack ${ref.trim()}`
  }, { actor_id: p.user.id, action: "COMPLIANCE.FILING.SUBMIT", entity: "compliance.filings", entity_ref: f.name, after: { ack: ref } })
  return null
}

export function renewLicence(id: string, until: string, p: EffectivePermissions) {
  const err = needCap(p, "compliance.manage")
  if (err) return err
  const l = getDB().company_licences.find((x) => x.id === id)!
  if (!until || until <= nowISO().slice(0, 10)) return problem(422, "Invalid expiry", "The renewed expiry must be in the future.", "VALIDATION")
  mutate((d) => {
    const x = d.company_licences.find((y) => y.id === id)!
    x.expiry_date = until
    x.status = "VALID"
    x.document = true
  }, { actor_id: p.user.id, action: "COMPLIANCE.LICENCE.RENEW", entity: "compliance.licences", entity_ref: l.number, before: { expiry: l.expiry_date }, after: { expiry: until } })
  return null
}

/** Finance Act 2026 income-tax filing windows (FR-MIS-004). */
export const TAX_WINDOWS = [
  { months: "Jul–Sep", effect: "5 % early-filing rebate (up to ৳25,000)", tone: "green" as const },
  { months: "Oct–Dec", effect: "Standard filing, no rebate", tone: "gray" as const },
  { months: "Jan–Mar", effect: "2 % additional tax", tone: "amber" as const },
  { months: "Apr–Jun", effect: "5 % additional tax", tone: "red" as const },
]
export function taxWindowIndex(iso: string) {
  const m = new Date(iso).getUTCMonth() + 1
  return m >= 7 && m <= 9 ? 0 : m >= 10 ? 1 : m <= 3 ? 2 : 3
}

/* ---------------- feedback & CAPA ---------------- */

export const CAPA_SLA_DAYS = 7

export function assignCapa(feedbackId: string, action: string, ownerId: string, p: EffectivePermissions) {
  const err = needCap(p, "feedback.manage")
  if (err) return err
  if (action.trim().length < 5) return problem(422, "Describe the action", "", "VALIDATION")
  const due = new Date(Date.parse(nowISO()) + CAPA_SLA_DAYS * DAY).toISOString().slice(0, 10)
  mutate((d) => {
    const f = d.feedback.find((x) => x.id === feedbackId)!
    f.capa = { action: action.trim(), owner_id: ownerId, due, status: "OPEN" }
  }, { actor_id: p.user.id, action: "FEEDBACK.CAPA.ASSIGN", entity: "crm.feedback", entity_ref: feedbackId.slice(0, 8), after: { due } })
  return null
}

export function closeCapa(feedbackId: string, p: EffectivePermissions) {
  const err = needCap(p, "feedback.manage")
  if (err) return err
  mutate((d) => {
    const f = d.feedback.find((x) => x.id === feedbackId)!
    if (f.capa) f.capa.status = "CLOSED"
  }, { actor_id: p.user.id, action: "FEEDBACK.CAPA.CLOSE", entity: "crm.feedback", entity_ref: feedbackId.slice(0, 8) })
  return null
}

/** Portal: customer answers the post-delivery survey (FR-MIS-005). Low scores need a root cause. */
export function submitFeedback(input: { jobId: string; csat: number; nps: number; rootCause: string | null; comment: string }, p: EffectivePermissions) {
  const err = needCap(p, "portal.feedback.submit", "feedback.manage")
  if (err) return err
  const db = getDB()
  const job = db.jobs.find((j) => j.id === input.jobId)!
  if (p.user.party_id && job.customer_id !== p.user.party_id) return problem(404, "Not found", "", "BOLA_DENIED")
  if (db.feedback.some((f) => f.job_id === input.jobId)) return problem(409, "Already submitted", "Thank you — feedback for this shipment is on file.", "IDEMPOTENCY_CONFLICT")
  if (input.csat < 1 || input.csat > 5) return problem(422, "Rate 1–5 stars", "", "VALIDATION")
  if (input.csat <= 2 && !input.rootCause) return problem(422, "Tell us what went wrong", "Pick the main reason so we can fix it.", "VALIDATION")
  mutate((d) => {
    d.feedback.unshift({ id: newId(), job_id: input.jobId, customer_id: job.customer_id, csat: input.csat, nps: input.nps, root_cause: input.rootCause, comment: input.comment.trim(), submitted_at: nowISO(), channel: "PORTAL", capa: null })
  }, { actor_id: p.user.id, action: "PORTAL.FEEDBACK.SUBMIT", entity: "crm.feedback", entity_ref: job.job_no, after: { csat: input.csat, nps: input.nps } })
  return null
}

/* ---------------- fleet & staff registers: create ---------------- */

export type VehicleInput = Pick<Vehicle, "reg_no" | "type" | "ownership" | "vendor_id" | "capacity_ton" | "brta_fitness_expiry" | "tax_token_expiry" | "route_permit_expiry" | "insurance_expiry" | "linked_bin" | "odometer_km" | "next_service_km" | "gps_device">

export function createVehicle(f: VehicleInput, p: EffectivePermissions) {
  const err = needCap(p, "fleet.manage")
  if (err) return { id: null, error: err }
  const db = getDB()
  const norm = (s: string) => s.replace(/\s+/g, " ").trim().toLowerCase()
  if (db.vehicles.some((v) => norm(v.reg_no) === norm(f.reg_no))) return { id: null, error: problem(409, "Already registered", `${f.reg_no} is already in the fleet register.`, "DUPLICATE") }
  if (f.ownership === "HIRED" && !f.vendor_id) return { id: null, error: problem(422, "Vendor required", "A hired vehicle needs its truck vendor.", "VALIDATION") }
  const today = nowISO().slice(0, 10)
  const expired = VEHICLE_DOCS.some(([k]) => f[k] < today)
  const id = newId()
  mutate((d) => {
    d.vehicles.push({ ...f, id, vendor_id: f.ownership === "HIRED" ? f.vendor_id : null, last_service_km: f.odometer_km, fuel_kmpl: null, fuel_anomaly: false, status: expired ? "BLOCKED" : "AVAILABLE" })
  }, { actor_id: p.user.id, action: "FLEET.VEHICLE.CREATE", entity: "fleet.vehicles", entity_ref: f.reg_no })
  return { id, error: null }
}

export interface EmployeeInput {
  name: string
  designation: string
  department: string
  branch_id: string
  type: "STAFF" | "DRIVER" | "WAREHOUSE_LABOR"
  join_date: string
  gross_salary_bdt: number
  bank_account: string
  licence_no: string | null
  licence_expiry: string | null
}

/** Login account created together with the employee (Users & scopes). */
export interface EmployeeAccount { email: string; role_id: string }

/** Default system role for a new employee of this type. */
export const defaultRoleFor = (type: EmployeeInput["type"]) => (type === "DRIVER" ? "driver" : type === "WAREHOUSE_LABOR" ? "warehouse_mgr" : "operations")

function checkAccount(acc: EmployeeAccount, exceptUserId: string | null) {
  const db = getDB()
  const email = acc.email.trim().toLowerCase()
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return problem(422, "Email required", "Give a valid work email for the login account.", "VALIDATION")
  if (db.users.some((u) => u.id !== exceptUserId && u.email.toLowerCase() === email)) return problem(409, "Email already used", `${acc.email} already belongs to another user account.`, "DUPLICATE")
  if (!acc.role_id || acc.role_id.startsWith("portal_")) return problem(422, "Role required", "Choose an internal system role for the account.", "VALIDATION")
  return null
}

function newUserFor(f: EmployeeInput, acc: EmployeeAccount, id: string) {
  const now = nowISO()
  const db = getDB()
  return {
    id, name: f.name, email: acc.email.trim().toLowerCase(), title: f.designation, role_id: acc.role_id, account_class: "INTERNAL" as const,
    branch_ids: [f.branch_id], port_codes: [], service_lines: ["FREIGHT", "CNF", "TRANSPORT", "WAREHOUSING", "BONDED_WAREHOUSING"] as User["service_lines"],
    warehouse_ids: [], party_id: null, max_approval_amount_bdt: 0, mfa_enabled: false, status: "ACTIVE", valid_from: now, valid_until: null,
    last_login_at: "", demo_order: Math.max(0, ...db.users.map((u) => u.demo_order)) + 1,
  }
}

/** Adds the employee AND their login account (linked by user_id). Nothing is saved if either check fails. */
export function createEmployee(f: EmployeeInput, acc: EmployeeAccount, p: EffectivePermissions) {
  const err = needCap(p, "hr.manage")
  if (err) return { id: null, error: err }
  const db = getDB()
  if (f.type === "DRIVER" && (!f.licence_no || !f.licence_expiry)) return { id: null, error: problem(422, "Licence required", "A driver needs a driving licence number and expiry.", "VALIDATION") }
  if (f.licence_no && db.employees.some((e) => e.licence_no?.toUpperCase() === f.licence_no!.toUpperCase())) return { id: null, error: problem(409, "Licence already on file", `Licence ${f.licence_no} belongs to another employee.`, "DUPLICATE") }
  const accErr = checkAccount(acc, null)
  if (accErr) return { id: null, error: accErr }
  const n = Math.max(0, ...db.employees.map((e) => Number(e.emp_no.replace(/\D/g, "")) || 0)) + 1
  const emp_no = `EMP-${String(n).padStart(4, "0")}`
  const id = newId()
  const userId = newId()
  const user = newUserFor(f, acc, userId)
  mutate((d) => {
    d.users.push(user)
    d.employees.push({ ...f, id, emp_no, user_id: userId, status: "ACTIVE", attendance: { present: 0, leave: 0, absent: 0 }, biometric_enrolled: false, biometric_purge_at: null })
  }, { actor_id: p.user.id, action: "HR.EMPLOYEE.CREATE", entity: "hr.employees", entity_ref: emp_no, after: { login: user.email, role: acc.role_id } })
  return { id, error: null }
}

/** Edit an employee's record. EMP number and status stay; changes are audited field by field. */
export function updateEmployee(id: string, f: EmployeeInput, acc: EmployeeAccount, p: EffectivePermissions) {
  const err = needCap(p, "hr.manage")
  if (err) return err
  const db = getDB()
  const cur = db.employees.find((e) => e.id === id)
  if (!cur) return problem(404, "Not found", "That employee no longer exists.", "NOT_FOUND")
  if (cur.status !== "ACTIVE") return problem(409, "Terminated", "A terminated employee’s record can’t be changed.", "STATE_INVALID")
  if (f.type === "DRIVER" && (!f.licence_no || !f.licence_expiry)) return problem(422, "Licence required", "A driver needs a driving licence number and expiry.", "VALIDATION")
  if (f.licence_no && db.employees.some((e) => e.id !== id && e.licence_no?.toUpperCase() === f.licence_no!.toUpperCase())) return problem(409, "Licence already on file", `Licence ${f.licence_no} belongs to another employee.`, "DUPLICATE")
  const linked = cur.user_id ? db.users.find((u) => u.id === cur.user_id) : undefined
  const accErr = checkAccount(acc, linked?.id ?? null)
  if (accErr) return accErr
  if (linked && linked.id === p.user.id && linked.role_id !== acc.role_id) return problem(409, "Not on yourself", "You can’t change your own role.", "RBAC_SELF_ACTION")
  const keys = Object.keys(f) as (keyof EmployeeInput)[]
  const changed = keys.filter((k) => cur[k] !== f[k])
  const accChanged = !linked || linked.email !== acc.email.trim().toLowerCase() || linked.role_id !== acc.role_id
  if (!changed.length && !accChanged) return problem(422, "Nothing changed", "Edit at least one field before saving.", "VALIDATION")
  const newUser = linked ? null : newUserFor(f, acc, newId())
  mutate((d) => {
    const e = d.employees.find((x) => x.id === id)!
    Object.assign(e, f)
    if (newUser) {
      d.users.push(newUser)
      e.user_id = newUser.id
    } else {
      // Keep the login account in step with the HR record.
      const u = d.users.find((x) => x.id === linked!.id)!
      u.name = f.name
      u.title = f.designation
      u.email = acc.email.trim().toLowerCase()
      u.role_id = acc.role_id
      if (!u.branch_ids.includes(f.branch_id)) u.branch_ids = [...u.branch_ids, f.branch_id]
    }
  }, {
    actor_id: p.user.id, action: "HR.EMPLOYEE.UPDATE", entity: "hr.employees", entity_ref: cur.emp_no,
    before: Object.fromEntries(changed.map((k) => [k, k === "gross_salary_bdt" || k === "bank_account" ? "•••" : cur[k]])),
    after: Object.fromEntries(changed.map((k) => [k, k === "gross_salary_bdt" || k === "bank_account" ? "•••" : f[k]])),
  })
  return null
}

