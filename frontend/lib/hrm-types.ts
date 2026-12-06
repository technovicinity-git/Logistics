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
