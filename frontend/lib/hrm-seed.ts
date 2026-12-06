/* Demo HRM data generated from the employee master (deterministic: same on server and client). */
import type * as H from "./hrm-types"
import { DEFAULT_HR_SETTINGS } from "./hrm-types"
import type { Employee, User } from "./types"

function rng(seed: number) {
  return () => {
    seed |= 0
    seed = (seed + 0x6d2b79f5) | 0
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}
const pad = (n: number) => String(n).padStart(2, "0")
const day = (d: Date) => `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`
const addDays = (iso: string, n: number) => day(new Date(Date.parse(iso + "T00:00:00Z") + n * 86_400_000))
const id = (prefix: string, n: number) => `${prefix}-${String(n).padStart(4, "0")}-0000-4000-8000-000000000000`

export const HOLIDAYS_2026: H.HrHoliday[] = [
  ["2026-02-21", "International Mother Language Day", "PUBLIC"],
  ["2026-03-20", "Eid-ul-Fitr (approx.)", "PUBLIC"],
  ["2026-03-21", "Eid-ul-Fitr (approx.)", "PUBLIC"],
  ["2026-03-26", "Independence Day", "PUBLIC"],
  ["2026-04-14", "Pohela Boishakh (Bengali New Year)", "PUBLIC"],
  ["2026-05-01", "May Day", "PUBLIC"],
  ["2026-05-27", "Eid-ul-Adha (approx.)", "PUBLIC"],
  ["2026-05-28", "Eid-ul-Adha (approx.)", "PUBLIC"],
  ["2026-12-16", "Victory Day", "PUBLIC"],
  ["2026-12-25", "Christmas Day", "PUBLIC"],
  ["2026-12-31", "Year-end closing (company)", "COMPANY"],
].map(([date, name, kind], i) => ({ id: id("hol", i + 1), date, name, kind: kind as H.HrHoliday["kind"] }))

export function buildHrmSeed(employees: Employee[], users: User[], today: string) {
  const r = rng(20261202)
  const pick = <T,>(a: T[]) => a[Math.floor(r() * a.length)]
  const active = employees.filter((e) => e.status === "ACTIVE")
  const admin = users.find((u) => u.role_id === "super_admin")?.id ?? users[0]?.id ?? ""
  const at = (d: string, h = 10) => `${d}T${pad(h - 6)}:00:00.000Z`

  // Departments & designations from the employee master.
  const deptNames = [...new Set(employees.map((e) => e.department))].sort()
  const hr_departments: H.HrDepartment[] = deptNames.map((name, i) => ({
    id: id("dep", i + 1), name, description: "", head_id: employees.filter((e) => e.department === name && e.type === "STAFF").sort((a, b) => b.gross_salary_bdt - a.gross_salary_bdt)[0]?.id ?? null,
  }))
  const deptId = (name: string) => hr_departments.find((d) => d.name === name)?.id ?? ""
  const seen = new Set<string>()
  const hr_designations: H.HrDesignation[] = []
  for (const e of employees) {
    const key = `${e.department}|${e.designation}`
    if (seen.has(key)) continue
    seen.add(key)
    hr_designations.push({ id: id("dsg", hr_designations.length + 1), name: e.designation, department_id: deptId(e.department), grade: e.gross_salary_bdt >= 150000 ? "M1" : e.gross_salary_bdt >= 80000 ? "M2" : e.gross_salary_bdt >= 40000 ? "E1" : "E2" })
  }

  // Salary structure: basic 60 %, house rent 30 %, medical 6 %, conveyance 4 % of gross.
  const hr_salaries: H.HrSalary[] = employees.map((e) => {
    const g = e.gross_salary_bdt
    const basic = Math.round(g * 0.6), house_rent = Math.round(g * 0.3), medical = Math.round(g * 0.06)
    return { employee_id: e.id, basic, house_rent, medical, conveyance: g - basic - house_rent - medical, other: 0, effective_from: "2026-01-01" }
  })

  // Attendance: last 12 working days (Friday is the weekly holiday).
  const hr_attendance: H.HrAttendance[] = []
  let n = 0
  for (let back = 18; back >= 1 && n < 12; back--) {
    const d = addDays(today, -back)
    if (new Date(d + "T00:00:00Z").getUTCDay() === 5 || HOLIDAYS_2026.some((h) => h.date === d)) continue
    n++
    for (const e of active) {
      const x = r()
      const status: H.AttendanceStatus = x < 0.04 ? "ABSENT" : x < 0.07 ? "LEAVE" : x < 0.16 ? "LATE" : "PRESENT"
      const inM = status === "LATE" ? 20 + Math.floor(r() * 50) : Math.floor(r() * 15)
      hr_attendance.push({
        id: `att-${e.id.slice(0, 8)}-${d}`, employee_id: e.id, date: d, status,
        check_in: status === "ABSENT" || status === "LEAVE" ? null : `09:${pad(Math.min(59, inM))}`,
        check_out: status === "ABSENT" || status === "LEAVE" ? null : `${17 + Math.floor(r() * 2)}:${pad(Math.floor(r() * 60))}`,
        note: null,
      })
    }
  }

  const dec = (status: H.RequestStatus, d: string, note: string | null = null): H.Decision & { status: H.RequestStatus } => ({ status, decided_by: status === "PENDING" ? null : admin, decided_at: status === "PENDING" ? null : at(d, 15), decision_note: note })

  const leaveTypes: H.LeaveType[] = ["CASUAL", "SICK", "EARNED", "CASUAL", "UNPAID", "SICK", "EARNED", "CASUAL"]
  const hr_leaves: H.HrLeave[] = leaveTypes.map((type, i) => {
    const e = active[(i * 3) % active.length]
    const from = addDays(today, i < 3 ? 4 + i * 3 : -25 + i * 2)
    const days = type === "EARNED" ? 3 : type === "UNPAID" ? 2 : 1 + (i % 2)
    const status: H.RequestStatus = i < 3 ? "PENDING" : i === 5 ? "REJECTED" : "APPROVED"
    return { id: id("lev", i + 1), employee_id: e.id, type, from, to: addDays(from, days - 1), days, reason: pick(["Family event", "Fever and doctor’s advice", "Personal work in hometown", "Child’s school admission", "Wedding in the family"]), requested_at: at(addDays(from, -6)), ...dec(status, addDays(from, -5), status === "REJECTED" ? "Peak shipping week; please reschedule" : null) }
  })

  const otStaff = active.filter((e) => e.type !== "STAFF" || e.department === "Operations")
  const hr_overtime: H.HrOvertime[] = Array.from({ length: 9 }, (_, i) => {
    const e = otStaff[(i * 2) % otStaff.length]
    const d = addDays(today, -2 - i * 2)
    const status: H.RequestStatus = i < 3 ? "PENDING" : i === 4 ? "REJECTED" : "APPROVED"
    return { id: id("ovt", i + 1), employee_id: e.id, date: d, hours: [2, 3, 4, 1.5, 2.5][i % 5], reason: pick(["Vessel berthing late — container unloading", "Month-end stock count", "Urgent customs examination", "Late delivery to Gazipur", "BSW permit follow-up"]), requested_at: at(d, 19), ...dec(status, addDays(d, 1), status === "REJECTED" ? "Not pre-approved by the line manager" : null) }
  })

  const cats: H.ExpenseCategory[] = ["TRAVEL", "MEALS", "MOBILE", "OFFICE_SUPPLIES", "TRAINING", "TRAVEL", "MEDICAL", "OTHER"]
  const hr_expenses: H.HrExpense[] = cats.map((category, i) => {
    const e = active[(i * 5 + 1) % active.length]
    const d = addDays(today, -3 - i * 3)
    const status = (i < 3 ? "PENDING" : i === 3 ? "REJECTED" : i === 4 ? "PAID" : "APPROVED") as H.HrExpense["status"]
    return {
      id: id("exp", i + 1), employee_id: e.id, date: d, category, amount_bdt: [1850, 640, 1200, 2350, 8500, 4200, 3100, 900][i],
      description: ["Uber to Chattogram port and back", "Team dinner after night shift", "Mobile bill (official use)", "Printer toner and paper", "Customs Act 2023 training fee", "Bus fare to Benapole", "Medical test (work injury)", "Courier of original B/L"][i],
      receipt: i !== 7, requested_at: at(d, 18), paid_in: status === "PAID" ? "2026-11" : null,
      ...dec(status === "PAID" ? "APPROVED" : status, addDays(d, 1), status === "REJECTED" ? "Receipt missing" : null), status,
    }
  })

  const assetRows: [string, H.AssetCategory, number][] = [
    ["Dell Latitude 5440 laptop", "LAPTOP", 128000], ["HP ProBook 450 laptop", "LAPTOP", 98000], ["Lenovo ThinkCentre desktop", "DESKTOP", 72000],
    ["Samsung Galaxy A35 (field phone)", "MOBILE", 38000], ["Samsung Galaxy A35 (field phone)", "MOBILE", 38000], ["Zebra barcode scanner", "EQUIPMENT", 54000],
    ["Executive desk and chair", "FURNITURE", 46000], ["Canon imageRUNNER printer", "EQUIPMENT", 165000], ["Toyota Axio (pool car)", "VEHICLE", 2350000], ["Yamaha FZ motorcycle (liaison)", "VEHICLE", 285000],
  ]
  const hr_assets: H.HrAsset[] = assetRows.map(([name, category, cost], i) => {
    const holder = i < 6 || i === 9 ? active[(i * 4 + 2) % active.length] : null
    const bought = addDays("2025-01-15", i * 37)
    const status: H.AssetStatus = i === 7 ? "IN_REPAIR" : holder ? "ASSIGNED" : "AVAILABLE"
    return {
      id: id("ast", i + 1), tag: `AST-${String(i + 1).padStart(4, "0")}`, name, category, serial_no: category === "FURNITURE" ? null : `SN${String(830000 + i * 7919)}`, purchase_date: bought, cost_bdt: cost,
      status, assigned_to: status === "ASSIGNED" ? holder!.id : null, assigned_at: status === "ASSIGNED" ? at(addDays(bought, 3)) : null,
      location: i % 2 ? "Chattogram Branch" : "Dhaka Head Office", notes: status === "IN_REPAIR" ? "Paper feed fault — sent to vendor" : null,
      history: [{ at: at(bought), event: "Purchased", by: admin }, ...(status === "ASSIGNED" ? [{ at: at(addDays(bought, 3)), event: `Assigned to ${holder!.name}`, by: admin }] : [])],
    }
  })

  const hr_loans: H.HrLoan[] = [
    { kind: "LOAN", amount_bdt: 120000, instalments: 12, months_paid: 4, status: "APPROVED", reason: "House rent advance (new flat)" },
    { kind: "ADVANCE", amount_bdt: 20000, instalments: 2, months_paid: 0, status: "PENDING", reason: "Medical treatment of a parent" },
    { kind: "ADVANCE", amount_bdt: 15000, instalments: 1, months_paid: 1, status: "CLOSED", reason: "Eid advance" },
    { kind: "LOAN", amount_bdt: 60000, instalments: 6, months_paid: 0, status: "PENDING", reason: "Motorcycle purchase for commuting" },
  ].map((x, i) => {
    const e = active[(i * 6 + 4) % active.length]
    const monthly = Math.round(x.amount_bdt / x.instalments)
    return {
      id: id("lon", i + 1), employee_id: e.id, kind: x.kind as H.HrLoan["kind"], amount_bdt: x.amount_bdt, instalments: x.instalments, monthly_bdt: monthly,
      start_month: x.status === "PENDING" ? "2027-01" : "2026-08", repaid_bdt: Math.min(x.amount_bdt, monthly * x.months_paid), reason: x.reason, requested_at: at(addDays(today, -40 + i * 9)),
      status: x.status as H.HrLoan["status"], decided_by: x.status === "PENDING" ? null : admin, decided_at: x.status === "PENDING" ? null : at(addDays(today, -38 + i * 9)), decision_note: null,
    }
  })

  const hr_appraisals: H.HrAppraisal[] = active.filter((e) => e.type === "STAFF").slice(0, 8).map((e, i) => ({
    id: id("apr", i + 1), employee_id: e.id, period: "2025", rating: [4, 5, 3, 4, 4, 3, 5, 4][i],
    goals: ["Cut GD lodgement time to under 2 days", "Grow key accounts by 15 %", "Zero overdue VAT filings", "Reduce demurrage cost per TEU", "Digitise the document checklist", "Train two junior staff", "Close 95 % of jobs within 10 days", "Improve on-time delivery to 92 %"][i],
    strengths: pick(["Ownership and follow-through", "Customer communication", "Attention to detail", "Problem solving under pressure"]),
    improvements: pick(["Delegate more", "Document handovers", "Plan peak weeks earlier", "Sharpen reporting"]),
    reviewer_id: admin, created_at: at("2026-01-20"),
  }))

  const kinds: H.EmpDocKind[] = ["NID", "CONTRACT", "CV", "PASSPORT", "CERTIFICATE"]
  const hr_emp_docs: H.HrEmpDoc[] = []
  active.slice(0, 10).forEach((e, i) => {
    hr_emp_docs.push({ id: id("edc", hr_emp_docs.length + 1), employee_id: e.id, kind: "NID", number: String(1990000000 + i * 104729), expiry: null, file_name: `${e.emp_no}_NID.pdf`, uploaded_at: at(e.join_date), uploaded_by: admin })
    const k = kinds[1 + (i % 4)]
    hr_emp_docs.push({ id: id("edc", hr_emp_docs.length + 1), employee_id: e.id, kind: k, number: k === "PASSPORT" ? `A0${String(5100000 + i * 331)}` : null, expiry: k === "PASSPORT" || k === "CONTRACT" ? addDays(today, i < 3 ? 12 + i * 8 : 200 + i * 40) : null, file_name: `${e.emp_no}_${k}.pdf`, uploaded_at: at(e.join_date), uploaded_by: admin })
  })
  for (const e of active.filter((x) => x.type === "DRIVER" && x.licence_no))
    hr_emp_docs.push({ id: id("edc", hr_emp_docs.length + 1), employee_id: e.id, kind: "DRIVING_LICENCE", number: e.licence_no, expiry: e.licence_expiry, file_name: `${e.emp_no}_DL.pdf`, uploaded_at: at(e.join_date), uploaded_by: admin })

  return { hr_settings: { ...DEFAULT_HR_SETTINGS } as H.HrSettings, hr_departments, hr_designations, hr_salaries, hr_attendance, hr_holidays: HOLIDAYS_2026, hr_leaves, hr_overtime, hr_expenses, hr_assets, hr_loans, hr_appraisals, hr_emp_docs }
}
