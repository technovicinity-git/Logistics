/* HRM data model: departments, attendance, leave, overtime, expenses, assets,
 * loans/advances, salary structure, appraisals and employee documents. */
type ID = string
type ISODate = string

export type RequestStatus = "PENDING" | "APPROVED" | "REJECTED"
/** Who decided a request, when, and why (reason required on reject). */
export interface Decision { decided_by: ID | null; decided_at: ISODate | null; decision_note: string | null }

export interface HrDepartment { id: ID; name: string; head_id: ID | null; description: string }
export interface HrDesignation { id: ID; name: string; department_id: ID; grade: string }

export type AttendanceStatus = "PRESENT" | "LATE" | "ABSENT" | "LEAVE" | "HOLIDAY" | "HALF_DAY"
export interface HrAttendance { id: ID; employee_id: ID; date: string; status: AttendanceStatus; check_in: string | null; check_out: string | null; note: string | null }
export interface HrHoliday { id: ID; date: string; name: string; kind: "PUBLIC" | "COMPANY" }

export type LeaveType = "CASUAL" | "SICK" | "EARNED" | "MATERNITY" | "UNPAID"
export interface HrLeave extends Decision { id: ID; employee_id: ID; type: LeaveType; from: string; to: string; days: number; reason: string; status: RequestStatus; requested_at: ISODate }

export interface HrOvertime extends Decision { id: ID; employee_id: ID; date: string; hours: number; reason: string; status: RequestStatus; requested_at: ISODate }

export type ExpenseCategory = "TRAVEL" | "MEALS" | "MOBILE" | "OFFICE_SUPPLIES" | "TRAINING" | "MEDICAL" | "OTHER"
export interface HrExpense extends Decision { id: ID; employee_id: ID; date: string; category: ExpenseCategory; amount_bdt: number; description: string; receipt: boolean; status: RequestStatus | "PAID"; requested_at: ISODate; paid_in: string | null }

export type AssetCategory = "LAPTOP" | "DESKTOP" | "MOBILE" | "VEHICLE" | "FURNITURE" | "EQUIPMENT" | "OTHER"
export type AssetStatus = "AVAILABLE" | "ASSIGNED" | "IN_REPAIR" | "DISPOSED"
export interface HrAsset { id: ID; tag: string; name: string; category: AssetCategory; serial_no: string | null; purchase_date: string; cost_bdt: number; status: AssetStatus; assigned_to: ID | null; assigned_at: ISODate | null; location: string; notes: string | null; history: { at: ISODate; event: string; by: ID }[] }

export interface HrLoan extends Decision { id: ID; employee_id: ID; kind: "ADVANCE" | "LOAN"; amount_bdt: number; instalments: number; monthly_bdt: number; start_month: string; repaid_bdt: number; reason: string; status: RequestStatus | "CLOSED"; requested_at: ISODate }

/** Monthly salary components (Bangladesh practice: basic + house rent + medical + conveyance). */
export interface HrSalary { employee_id: ID; basic: number; house_rent: number; medical: number; conveyance: number; other: number; effective_from: string }

export interface HrAppraisal { id: ID; employee_id: ID; period: string; rating: number; goals: string; strengths: string; improvements: string; reviewer_id: ID; created_at: ISODate }

export type EmpDocKind = "NID" | "CV" | "CONTRACT" | "CERTIFICATE" | "PASSPORT" | "DRIVING_LICENCE" | "OTHER"
export interface HrEmpDoc { id: ID; employee_id: ID; kind: EmpDocKind; number: string | null; expiry: string | null; file_name: string; uploaded_at: ISODate; uploaded_by: ID }

/** Company-wide HRM rules (Administration → Settings → HRM). */
export interface HrSettings {
  /** Weekly days off, 0 = Sunday … 6 = Saturday (Bangladesh: Friday). */
  weekly_off: number[]
  office_start: string
  office_end: string
  /** Check-in later than office start + this many minutes is marked Late. */
  late_after_min: number
  leave_days: { CASUAL: number; SICK: number; EARNED: number; MATERNITY: number }
  ot_multiplier: number
  /** Monthly hours used for the basic hourly rate (Labour Act: 208). */
  ot_divisor_hours: number
  ot_daily_cap: number
  /** Days in a month used to deduct absences / unpaid leave. */
  unpaid_divisor_days: number
  basic_min_pct: number
  tds_monthly_threshold: number
  tds_rate_pct: number
  expense_receipt_over: number
  expense_max: number
  loan_max_pct: number
  loan_max_instalments: number
}

export const DEFAULT_HR_SETTINGS: HrSettings = {
  weekly_off: [5],
  office_start: "09:00",
  office_end: "17:00",
  late_after_min: 15,
  leave_days: { CASUAL: 10, SICK: 14, EARNED: 18, MATERNITY: 112 },
  ot_multiplier: 2,
  ot_divisor_hours: 208,
  ot_daily_cap: 6,
  unpaid_divisor_days: 30,
  basic_min_pct: 50,
  tds_monthly_threshold: 41_667,
  tds_rate_pct: 5,
  expense_receipt_over: 5000,
  expense_max: 500_000,
  loan_max_pct: 40,
  loan_max_instalments: 36,
}
