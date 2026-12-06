"use client"

/* HRM actions. Every change goes through mutate() with an audit event. Requests (leave,
 * overtime, expenses, loans) start PENDING and only APPROVED ones reach payroll. */
import { getDB, mutate, newId, nowISO } from "./store"
import type { DB } from "./seed"
import type { EffectivePermissions } from "./rbac"
import type { Problem } from "./workflow"
import type * as H from "./hrm-types"

const problem = (status: number, title: string, detail: string, code: string): Problem => ({ status, title, detail, code })
const need = (p: EffectivePermissions) => (p.capabilities.includes("hr.manage") ? null : problem(403, "Forbidden", "Missing capability hr.manage.", "RBAC_CAPABILITY_MISSING"))
const audit = (p: EffectivePermissions, action: string, entity: string, ref: string, after?: unknown, before?: unknown) => ({ actor_id: p.user.id, action, entity, entity_ref: ref, after, before })
const empName = (id: string) => getDB().employees.find((e) => e.id === id)?.name ?? id
const daysBetween = (from: string, to: string) => Math.round((Date.parse(to) - Date.parse(from)) / 86_400_000) + 1
const overlaps = (a1: string, a2: string, b1: string, b2: string) => a1 <= b2 && b1 <= a2

/* ---------------- leave rules (Bangladesh Labour Act defaults) ---------------- */

export const LEAVE_TYPES: { type: H.LeaveType; label: string; days: number | null; paid: boolean }[] = [
  { type: "CASUAL", label: "Casual leave", days: 10, paid: true },
  { type: "SICK", label: "Sick leave", days: 14, paid: true },
  { type: "EARNED", label: "Earned (annual) leave", days: 18, paid: true },
  { type: "MATERNITY", label: "Maternity leave", days: 112, paid: true },
  { type: "UNPAID", label: "Unpaid leave", days: null, paid: false },
]

/** Days used / left this calendar year per leave type (approved + pending count as used). */
export function leaveBalance(db: DB, employeeId: string, year: string) {
  return LEAVE_TYPES.map((t) => {
    const used = (db.hr_leaves ?? []).filter((l) => l.employee_id === employeeId && l.type === t.type && l.status !== "REJECTED" && l.from.startsWith(year)).reduce((s, l) => s + l.days, 0)
    return { ...t, used, left: t.days == null ? null : Math.max(0, t.days - used) }
  })
}

/** Hourly overtime rate: Bangladesh Labour Act s.108 — twice the ordinary basic hourly rate (basic ÷ 208 h). */
export const overtimeRate = (db: DB, employeeId: string) => {
  const s = (db.hr_salaries ?? []).find((x) => x.employee_id === employeeId)
  return s ? Math.round(((s.basic / 208) * 2) * 100) / 100 : 0
}
export const grossOf = (s: H.HrSalary | undefined) => (s ? s.basic + s.house_rent + s.medical + s.conveyance + s.other : 0)

/* ---------------- generic decision (approve / reject) ---------------- */

type ReqKey = "hr_leaves" | "hr_overtime" | "hr_expenses" | "hr_loans"
const REQ_LABEL: Record<ReqKey, string> = { hr_leaves: "Leave", hr_overtime: "Overtime", hr_expenses: "Expense claim", hr_loans: "Loan / advance" }

export function decideRequest(key: ReqKey, id: string, approve: boolean, note: string, p: EffectivePermissions) {
  const err = need(p)
  if (err) return err
  const row = (getDB()[key] as { id: string; status: string; employee_id: string }[]).find((x) => x.id === id)
  if (!row) return problem(404, "Not found", "That request no longer exists.", "NOT_FOUND")
  if (row.status !== "PENDING") return problem(409, "Already decided", `This request is ${row.status.toLowerCase()}.`, "STATE_INVALID")
  if (!approve && note.trim().length < 5) return problem(422, "Reason required", "Say why the request is rejected (at least 5 characters).", "VALIDATION")
  mutate((d) => {
    const x = (d[key] as unknown as (H.Decision & { id: string; status: string })[]).find((y) => y.id === id)!
    x.status = approve ? "APPROVED" : "REJECTED"
    x.decided_by = p.user.id
    x.decided_at = nowISO()
    x.decision_note = note.trim() || null
  }, audit(p, `HR.${key.slice(3).toUpperCase()}.${approve ? "APPROVE" : "REJECT"}`, `hr.${key.slice(3)}`, `${REQ_LABEL[key]} · ${empName(row.employee_id)}`, { note: note.trim() || null }))
  return null
}

/** Withdraw a request that hasn't been decided yet. */
export function cancelRequest(key: ReqKey, id: string, p: EffectivePermissions) {
  const err = need(p)
  if (err) return err
  const row = (getDB()[key] as { id: string; status: string; employee_id: string }[]).find((x) => x.id === id)
  if (!row) return problem(404, "Not found", "That request no longer exists.", "NOT_FOUND")
  if (row.status !== "PENDING") return problem(409, "Already decided", "Only pending requests can be withdrawn.", "STATE_INVALID")
  mutate((d) => {
    ;(d[key] as unknown as { id: string }[]).splice((d[key] as unknown as { id: string }[]).findIndex((y) => y.id === id), 1)
  }, audit(p, `HR.${key.slice(3).toUpperCase()}.WITHDRAW`, `hr.${key.slice(3)}`, `${REQ_LABEL[key]} · ${empName(row.employee_id)}`))
  return null
}

/* ---------------- departments & designations ---------------- */

export function saveDepartment(f: { name: string; head_id: string | null; description: string }, id: string | null, p: EffectivePermissions) {
  const err = need(p)
  if (err) return err
  const db = getDB()
  if (db.hr_departments.some((d) => d.id !== id && d.name.toLowerCase() === f.name.trim().toLowerCase())) return problem(409, "Already exists", `There is already a department called ${f.name}.`, "DUPLICATE")
  const before = id ? db.hr_departments.find((d) => d.id === id) : undefined
  mutate((d) => {
    if (id) {
      const x = d.hr_departments.find((y) => y.id === id)!
      // Renaming a department renames it on every employee too.
      if (before && before.name !== f.name.trim()) for (const e of d.employees) if (e.department === before.name) e.department = f.name.trim()
      Object.assign(x, { ...f, name: f.name.trim() })
    } else d.hr_departments.push({ id: newId(), ...f, name: f.name.trim() })
  }, audit(p, id ? "HR.DEPARTMENT.UPDATE" : "HR.DEPARTMENT.CREATE", "hr.departments", f.name))
  return null
}

export function deleteDepartment(id: string, p: EffectivePermissions) {
  const err = need(p)
  if (err) return err
  const db = getDB()
  const dep = db.hr_departments.find((d) => d.id === id)
  if (!dep) return problem(404, "Not found", "", "NOT_FOUND")
  const n = db.employees.filter((e) => e.department === dep.name && e.status === "ACTIVE").length
  if (n) return problem(409, "Department in use", `${n} active employee(s) belong to ${dep.name}. Move them first.`, "IN_USE")
  if (db.hr_designations.some((x) => x.department_id === id)) return problem(409, "Department in use", "Delete or move its designations first.", "IN_USE")
  mutate((d) => {
    d.hr_departments = d.hr_departments.filter((x) => x.id !== id)
  }, audit(p, "HR.DEPARTMENT.DELETE", "hr.departments", dep.name))
  return null
}

export function saveDesignation(f: { name: string; department_id: string; grade: string }, id: string | null, p: EffectivePermissions) {
  const err = need(p)
  if (err) return err
  const db = getDB()
  if (db.hr_designations.some((d) => d.id !== id && d.department_id === f.department_id && d.name.toLowerCase() === f.name.trim().toLowerCase())) return problem(409, "Already exists", "This department already has that designation.", "DUPLICATE")
  mutate((d) => {
    if (id) Object.assign(d.hr_designations.find((y) => y.id === id)!, { ...f, name: f.name.trim() })
    else d.hr_designations.push({ id: newId(), ...f, name: f.name.trim() })
  }, audit(p, id ? "HR.DESIGNATION.UPDATE" : "HR.DESIGNATION.CREATE", "hr.designations", f.name))
  return null
}

export function deleteDesignation(id: string, p: EffectivePermissions) {
  const err = need(p)
  if (err) return err
  const db = getDB()
  const x = db.hr_designations.find((d) => d.id === id)
  if (!x) return problem(404, "Not found", "", "NOT_FOUND")
  const n = db.employees.filter((e) => e.designation === x.name && e.status === "ACTIVE").length
  if (n) return problem(409, "Designation in use", `${n} active employee(s) have this designation.`, "IN_USE")
  mutate((d) => {
    d.hr_designations = d.hr_designations.filter((y) => y.id !== id)
  }, audit(p, "HR.DESIGNATION.DELETE", "hr.designations", x.name))
  return null
}

/* ---------------- attendance & holidays ---------------- */

export function setAttendance(f: { employee_id: string; date: string; status: H.AttendanceStatus; check_in: string; check_out: string; note: string }, p: EffectivePermissions) {
  const err = need(p)
  if (err) return err
  if (f.date > nowISO().slice(0, 10)) return problem(422, "Future date", "Attendance can’t be recorded for a future day.", "VALIDATION")
  const timed = f.status === "PRESENT" || f.status === "LATE" || f.status === "HALF_DAY"
  if (timed && !f.check_in) return problem(422, "Check-in required", "Give the check-in time.", "VALIDATION")
  if (timed && f.check_out && f.check_out <= f.check_in) return problem(422, "Check the times", "Check-out must be after check-in.", "VALIDATION")
  mutate((d) => {
    const row = { employee_id: f.employee_id, date: f.date, status: f.status, check_in: timed ? f.check_in : null, check_out: timed ? f.check_out || null : null, note: f.note.trim() || null }
    const x = d.hr_attendance.find((y) => y.employee_id === f.employee_id && y.date === f.date)
    if (x) Object.assign(x, row)
    else d.hr_attendance.push({ id: newId(), ...row })
  }, audit(p, "HR.ATTENDANCE.SET", "hr.attendance", `${empName(f.employee_id)} · ${f.date}`, { status: f.status }))
  return null
}

/** Mark everyone without a record that day as present (09:00–17:00). */
export function markAllPresent(date: string, p: EffectivePermissions) {
  const err = need(p)
  if (err) return err
  if (date > nowISO().slice(0, 10)) return problem(422, "Future date", "Attendance can’t be recorded for a future day.", "VALIDATION")
  const db = getDB()
  const missing = db.employees.filter((e) => e.status === "ACTIVE" && !db.hr_attendance.some((a) => a.employee_id === e.id && a.date === date))
  if (!missing.length) return problem(409, "Nothing to mark", "Everyone already has attendance for this day.", "STATE_INVALID")
  mutate((d) => {
    for (const e of missing) d.hr_attendance.push({ id: newId(), employee_id: e.id, date, status: "PRESENT", check_in: "09:00", check_out: "17:00", note: null })
  }, audit(p, "HR.ATTENDANCE.BULK_PRESENT", "hr.attendance", date, { count: missing.length }))
  return null
}

export function saveHoliday(f: { date: string; name: string; kind: H.HrHoliday["kind"] }, id: string | null, p: EffectivePermissions) {
  const err = need(p)
  if (err) return err
  if (getDB().hr_holidays.some((h) => h.id !== id && h.date === f.date)) return problem(409, "Date taken", "There is already a holiday on that date.", "DUPLICATE")
  mutate((d) => {
    if (id) Object.assign(d.hr_holidays.find((h) => h.id === id)!, { ...f, name: f.name.trim() })
    else d.hr_holidays.push({ id: newId(), ...f, name: f.name.trim() })
  }, audit(p, id ? "HR.HOLIDAY.UPDATE" : "HR.HOLIDAY.CREATE", "hr.holidays", `${f.date} ${f.name}`))
  return null
}

export function deleteHoliday(id: string, p: EffectivePermissions) {
  const err = need(p)
  if (err) return err
  const h = getDB().hr_holidays.find((x) => x.id === id)
  if (!h) return problem(404, "Not found", "", "NOT_FOUND")
  mutate((d) => {
    d.hr_holidays = d.hr_holidays.filter((x) => x.id !== id)
  }, audit(p, "HR.HOLIDAY.DELETE", "hr.holidays", `${h.date} ${h.name}`))
  return null
}

/* ---------------- leave / overtime / expense / loan requests ---------------- */

export function requestLeave(f: { employee_id: string; type: H.LeaveType; from: string; to: string; reason: string }, p: EffectivePermissions) {
  const err = need(p)
  if (err) return err
  if (f.to < f.from) return problem(422, "Check the dates", "The leave can’t end before it starts.", "VALIDATION")
  const db = getDB()
  const days = daysBetween(f.from, f.to)
  const clash = db.hr_leaves.find((l) => l.employee_id === f.employee_id && l.status !== "REJECTED" && overlaps(l.from, l.to, f.from, f.to))
  if (clash) return problem(409, "Overlapping leave", `${empName(f.employee_id)} already has leave from ${clash.from} to ${clash.to}.`, "OVERLAP")
  const bal = leaveBalance(db, f.employee_id, f.from.slice(0, 4)).find((b) => b.type === f.type)!
  if (bal.left != null && days > bal.left) return problem(422, "Not enough leave", `${bal.label}: ${bal.left} day(s) left this year, ${days} requested.`, "LEAVE_BALANCE")
  mutate((d) => {
    d.hr_leaves.push({ id: newId(), ...f, reason: f.reason.trim(), days, status: "PENDING", requested_at: nowISO(), decided_by: null, decided_at: null, decision_note: null })
  }, audit(p, "HR.LEAVE.REQUEST", "hr.leaves", `${empName(f.employee_id)} · ${f.type} ${f.from}→${f.to}`))
  return null
}

export function requestOvertime(f: { employee_id: string; date: string; hours: number; reason: string }, p: EffectivePermissions) {
  const err = need(p)
  if (err) return err
  if (f.date > nowISO().slice(0, 10)) return problem(422, "Future date", "Record overtime after it is worked.", "VALIDATION")
  const db = getDB()
  const sameDay = db.hr_overtime.filter((o) => o.employee_id === f.employee_id && o.date === f.date && o.status !== "REJECTED").reduce((s, o) => s + o.hours, 0)
  if (sameDay + f.hours > 6) return problem(422, "Too many hours", "Overtime is capped at 6 hours a day.", "VALIDATION")
  mutate((d) => {
    d.hr_overtime.push({ id: newId(), ...f, reason: f.reason.trim(), status: "PENDING", requested_at: nowISO(), decided_by: null, decided_at: null, decision_note: null })
  }, audit(p, "HR.OVERTIME.REQUEST", "hr.overtime", `${empName(f.employee_id)} · ${f.date} ${f.hours} h`))
  return null
}

export function submitExpense(f: { employee_id: string; date: string; category: H.ExpenseCategory; amount_bdt: number; description: string; receipt: boolean }, p: EffectivePermissions) {
  const err = need(p)
  if (err) return err
  if (f.date > nowISO().slice(0, 10)) return problem(422, "Future date", "Claim an expense after it is spent.", "VALIDATION")
  if (f.amount_bdt > 5000 && !f.receipt) return problem(422, "Receipt required", "Claims above ৳5,000 need a receipt.", "VALIDATION")
  mutate((d) => {
    d.hr_expenses.push({ id: newId(), ...f, description: f.description.trim(), status: "PENDING", requested_at: nowISO(), paid_in: null, decided_by: null, decided_at: null, decision_note: null })
  }, audit(p, "HR.EXPENSE.SUBMIT", "hr.expenses", `${empName(f.employee_id)} · ৳${f.amount_bdt}`))
  return null
}

export function requestLoan(f: { employee_id: string; kind: H.HrLoan["kind"]; amount_bdt: number; instalments: number; start_month: string; reason: string }, p: EffectivePermissions) {
  const err = need(p)
  if (err) return err
  const db = getDB()
  const open = db.hr_loans.find((l) => l.employee_id === f.employee_id && (l.status === "PENDING" || (l.status === "APPROVED" && l.repaid_bdt < l.amount_bdt)))
  if (open) return problem(409, "Loan already open", `${empName(f.employee_id)} already has an open ${open.kind.toLowerCase()} of ৳${open.amount_bdt.toLocaleString("en-IN")}.`, "DUPLICATE")
  const gross = grossOf(db.hr_salaries.find((s) => s.employee_id === f.employee_id))
  const monthly = Math.ceil(f.amount_bdt / f.instalments)
  if (gross && monthly > gross * 0.4) return problem(422, "Instalment too high", `The monthly instalment (৳${monthly.toLocaleString("en-IN")}) can’t exceed 40 % of gross salary (৳${Math.floor(gross * 0.4).toLocaleString("en-IN")}). Use more instalments.`, "VALIDATION")
  mutate((d) => {
    d.hr_loans.push({ id: newId(), ...f, reason: f.reason.trim(), monthly_bdt: monthly, repaid_bdt: 0, status: "PENDING", requested_at: nowISO(), decided_by: null, decided_at: null, decision_note: null })
  }, audit(p, "HR.LOAN.REQUEST", "hr.loans", `${empName(f.employee_id)} · ${f.kind} ৳${f.amount_bdt}`))
  return null
}

/* ---------------- assets ---------------- */

export type AssetInput = Pick<H.HrAsset, "name" | "category" | "serial_no" | "purchase_date" | "cost_bdt" | "location" | "notes">

export function saveAsset(f: AssetInput, id: string | null, p: EffectivePermissions) {
  const err = need(p)
  if (err) return err
  const db = getDB()
  if (f.serial_no && db.hr_assets.some((a) => a.id !== id && a.serial_no?.toLowerCase() === f.serial_no!.toLowerCase())) return problem(409, "Serial already registered", `Serial ${f.serial_no} is already on another asset.`, "DUPLICATE")
  const n = Math.max(0, ...db.hr_assets.map((a) => Number(a.tag.replace(/\D/g, "")) || 0)) + 1
  const tag = `AST-${String(n).padStart(4, "0")}`
  mutate((d) => {
    if (id) {
      const x = d.hr_assets.find((a) => a.id === id)!
      Object.assign(x, f)
      x.history.push({ at: nowISO(), event: "Details updated", by: p.user.id })
    } else d.hr_assets.push({ id: newId(), tag, ...f, status: "AVAILABLE", assigned_to: null, assigned_at: null, history: [{ at: nowISO(), event: "Registered", by: p.user.id }] })
  }, audit(p, id ? "HR.ASSET.UPDATE" : "HR.ASSET.CREATE", "hr.assets", id ? (db.hr_assets.find((a) => a.id === id)?.tag ?? id) : tag, { name: f.name }))
  return null
}

export function assignAsset(id: string, employeeId: string, p: EffectivePermissions) {
  const err = need(p)
  if (err) return err
  const a = getDB().hr_assets.find((x) => x.id === id)
  if (!a) return problem(404, "Not found", "", "NOT_FOUND")
  if (a.status !== "AVAILABLE") return problem(409, "Not available", `${a.tag} is ${a.status.toLowerCase().replace("_", " ")}.`, "STATE_INVALID")
  mutate((d) => {
    const x = d.hr_assets.find((y) => y.id === id)!
    x.status = "ASSIGNED"
    x.assigned_to = employeeId
    x.assigned_at = nowISO()
    x.history.push({ at: nowISO(), event: `Assigned to ${empName(employeeId)}`, by: p.user.id })
  }, audit(p, "HR.ASSET.ASSIGN", "hr.assets", a.tag, { to: empName(employeeId) }))
  return null
}

/** Return to store, send for repair, or dispose. */
export function setAssetStatus(id: string, status: "AVAILABLE" | "IN_REPAIR" | "DISPOSED", note: string, p: EffectivePermissions) {
  const err = need(p)
  if (err) return err
  const a = getDB().hr_assets.find((x) => x.id === id)
  if (!a) return problem(404, "Not found", "", "NOT_FOUND")
  if (a.status === "DISPOSED") return problem(409, "Disposed", "A disposed asset can’t change any more.", "STATE_INVALID")
  if (status === "DISPOSED" && note.trim().length < 5) return problem(422, "Reason required", "Say why the asset is disposed (at least 5 characters).", "VALIDATION")
  const word = { AVAILABLE: a.status === "ASSIGNED" ? `Returned by ${empName(a.assigned_to ?? "")}` : "Back in store", IN_REPAIR: "Sent for repair", DISPOSED: "Disposed" }[status]
  mutate((d) => {
    const x = d.hr_assets.find((y) => y.id === id)!
    x.status = status
    x.assigned_to = null
    x.assigned_at = null
    x.history.push({ at: nowISO(), event: note.trim() ? `${word} — ${note.trim()}` : word, by: p.user.id })
  }, audit(p, `HR.ASSET.${status}`, "hr.assets", a.tag, { note: note.trim() || null }))
  return null
}

export function deleteAsset(id: string, p: EffectivePermissions) {
  const err = need(p)
  if (err) return err
  const a = getDB().hr_assets.find((x) => x.id === id)
  if (!a) return problem(404, "Not found", "", "NOT_FOUND")
  if (a.history.length > 1) return problem(409, "Asset has history", "It has been assigned or changed before. Dispose of it instead, so the history stays.", "IN_USE")
  mutate((d) => {
    d.hr_assets = d.hr_assets.filter((x) => x.id !== id)
  }, audit(p, "HR.ASSET.DELETE", "hr.assets", a.tag))
  return null
}

/* ---------------- salary structure & payroll ---------------- */

export function saveSalary(f: Omit<H.HrSalary, "effective_from"> & { effective_from: string }, p: EffectivePermissions) {
  const err = need(p)
  if (err) return err
  const total = grossOf(f as H.HrSalary)
  if (total <= 0) return problem(422, "Salary required", "The salary must be more than 0.", "VALIDATION")
  if (f.basic < total * 0.5) return problem(422, "Basic too low", "Basic should be at least 50 % of gross (it drives overtime and gratuity).", "VALIDATION")
  const before = getDB().hr_salaries.find((s) => s.employee_id === f.employee_id)
  mutate((d) => {
    const x = d.hr_salaries.find((s) => s.employee_id === f.employee_id)
    if (x) Object.assign(x, f)
    else d.hr_salaries.push({ ...f })
    const e = d.employees.find((y) => y.id === f.employee_id)
    if (e) e.gross_salary_bdt = total
  }, audit(p, "HR.SALARY.UPDATE", "hr.salaries", empName(f.employee_id), { gross: "•••" }, before ? { gross: "•••" } : null))
  return null
}

/** What a month's payroll would pay one employee. */
export function payslipFor(db: DB, employeeId: string, period: string) {
  const s = db.hr_salaries.find((x) => x.employee_id === employeeId)
  const salary = grossOf(s)
  const monthEnd = `${period}-31`
  const otHours = db.hr_overtime.filter((o) => o.employee_id === employeeId && o.status === "APPROVED" && o.date.startsWith(period)).reduce((t, o) => t + o.hours, 0)
  const overtime = Math.round(otHours * overtimeRate(db, employeeId))
  const unpaidLeave = db.hr_leaves.filter((l) => l.employee_id === employeeId && l.status === "APPROVED" && l.type === "UNPAID" && overlaps(l.from, l.to, `${period}-01`, monthEnd))
    .reduce((t, l) => t + daysBetween(l.from < `${period}-01` ? `${period}-01` : l.from, l.to > monthEnd ? monthEnd : l.to), 0)
  const absent = db.hr_attendance.filter((a) => a.employee_id === employeeId && a.status === "ABSENT" && a.date.startsWith(period)).length
  const unpaidDays = unpaidLeave + absent
  const unpaid = Math.round((salary / 30) * unpaidDays)
  const loans = db.hr_loans.filter((l) => l.employee_id === employeeId && l.status === "APPROVED" && l.start_month <= period && l.repaid_bdt < l.amount_bdt)
  const loan = loans.reduce((t, l) => t + Math.min(l.monthly_bdt, l.amount_bdt - l.repaid_bdt), 0)
  const expenses = db.hr_expenses.filter((x) => x.employee_id === employeeId && x.status === "APPROVED")
  const reimbursement = expenses.reduce((t, x) => t + x.amount_bdt, 0)
  const gross = salary + overtime
  const tds = gross > 41_667 ? Math.round(gross * 0.05) : 0 // above BDT 5 lakh a year
  const net = gross - unpaid - tds - loan + reimbursement
  return { salary, otHours, overtime, unpaidDays, unpaid, loan, reimbursement, gross, tds, net, loanIds: loans.map((l) => l.id), expenseIds: expenses.map((x) => x.id) }
}

/** Builds the month's payroll run (Pending approval) and books loan instalments and reimbursements into it. */
export function generatePayroll(period: string, p: EffectivePermissions) {
  const err = need(p)
  if (err) return err
  if (!/^\d{4}-\d{2}$/.test(period)) return problem(422, "Pick a month", "Choose the payroll month.", "VALIDATION")
  const db = getDB()
  if (db.payroll_runs.some((r) => r.period === period)) return problem(409, "Already generated", `Payroll for ${period} already exists.`, "DUPLICATE")
  const staff = db.employees.filter((e) => e.status === "ACTIVE")
  const slips = staff.map((e) => ({ e, s: payslipFor(db, e.id, period) })).filter((x) => x.s.salary > 0)
  if (!slips.length) return problem(422, "No salaries", "Set salary structures first.", "VALIDATION")
  const lines = slips.map(({ e, s }) => ({ employee_id: e.id, basic_gross: s.salary, trip_allowance: 0, incentive: s.overtime, overtime: s.overtime, unpaid_deduction: s.unpaid, loan_deduction: s.loan, reimbursement: s.reimbursement, gross: s.gross, tds: s.tds, net: s.net }))
  const totals = lines.reduce((t, l) => ({ gross: t.gross + l.gross, tds: t.tds + l.tds, net: t.net + l.net }), { gross: 0, tds: 0, net: 0 })
  mutate((d) => {
    d.payroll_runs.push({ id: newId(), period, status: "PENDING_APPROVAL", lines, totals, prepared_by: p.user.id, approved_by: null, disbursed_at: null })
    for (const { s } of slips) {
      for (const lid of s.loanIds) {
        const l = d.hr_loans.find((x) => x.id === lid)!
        l.repaid_bdt = Math.min(l.amount_bdt, l.repaid_bdt + l.monthly_bdt)
        if (l.repaid_bdt >= l.amount_bdt) l.status = "CLOSED"
      }
      for (const xid of s.expenseIds) {
        const x = d.hr_expenses.find((y) => y.id === xid)!
        x.status = "PAID"
        x.paid_in = period
      }
    }
  }, audit(p, "HR.PAYROLL.GENERATE", "hr.payroll_runs", period, { employees: lines.length, net: totals.net }))
  return null
}

/* ---------------- performance & documents ---------------- */

export function saveAppraisal(f: Omit<H.HrAppraisal, "id" | "reviewer_id" | "created_at">, id: string | null, p: EffectivePermissions) {
  const err = need(p)
  if (err) return err
  if (getDB().hr_appraisals.some((a) => a.id !== id && a.employee_id === f.employee_id && a.period === f.period)) return problem(409, "Already appraised", `${empName(f.employee_id)} already has an appraisal for ${f.period}.`, "DUPLICATE")
  mutate((d) => {
    if (id) Object.assign(d.hr_appraisals.find((a) => a.id === id)!, f)
    else d.hr_appraisals.push({ id: newId(), ...f, reviewer_id: p.user.id, created_at: nowISO() })
  }, audit(p, id ? "HR.APPRAISAL.UPDATE" : "HR.APPRAISAL.CREATE", "hr.appraisals", `${empName(f.employee_id)} · ${f.period}`, { rating: f.rating }))
  return null
}

export function deleteAppraisal(id: string, p: EffectivePermissions) {
  const err = need(p)
  if (err) return err
  const a = getDB().hr_appraisals.find((x) => x.id === id)
  if (!a) return problem(404, "Not found", "", "NOT_FOUND")
  mutate((d) => {
    d.hr_appraisals = d.hr_appraisals.filter((x) => x.id !== id)
  }, audit(p, "HR.APPRAISAL.DELETE", "hr.appraisals", `${empName(a.employee_id)} · ${a.period}`))
  return null
}

export function addEmpDoc(f: { employee_id: string; kind: H.EmpDocKind; number: string; expiry: string; file_name: string }, p: EffectivePermissions) {
  const err = need(p)
  if (err) return err
  mutate((d) => {
    d.hr_emp_docs.push({ id: newId(), employee_id: f.employee_id, kind: f.kind, number: f.number.trim() || null, expiry: f.expiry || null, file_name: f.file_name, uploaded_at: nowISO(), uploaded_by: p.user.id })
  }, audit(p, "HR.DOCUMENT.UPLOAD", "hr.employee_documents", `${empName(f.employee_id)} · ${f.kind}`))
  return null
}

export function deleteEmpDoc(id: string, p: EffectivePermissions) {
  const err = need(p)
  if (err) return err
  const x = getDB().hr_emp_docs.find((y) => y.id === id)
  if (!x) return problem(404, "Not found", "", "NOT_FOUND")
  mutate((d) => {
    d.hr_emp_docs = d.hr_emp_docs.filter((y) => y.id !== id)
  }, audit(p, "HR.DOCUMENT.DELETE", "hr.employee_documents", `${empName(x.employee_id)} · ${x.kind}`))
  return null
}
