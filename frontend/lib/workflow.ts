"use client"

/* Workflow actions (the demo stand-in for DRF workflow endpoints such as
 * POST …/approve/, …/finalize/, …/close/). Each action enforces its SoD rule
 * and lifecycle predicates and writes an audit event. Returns an RFC 9457
 * style problem on refusal, or null on success. */
import { getDB, mutate, nowISO } from "./store"
import type { DB } from "./seed"
import { reference } from "./seed"
import { actsAs, approvalLimitViolation, sodViolation, STEP_UP_THRESHOLD_BDT, type EffectivePermissions } from "./rbac"
import { ROLES_ENFORCED } from "./access-mode"
import { closingChecks } from "./closing"
import type { CycleCount, Job, JobStage, VendorBill } from "./types"

export interface Problem {
  status: number
  title: string
  detail: string
  code: string
}
const problem = (status: number, title: string, detail: string, code: string): Problem => ({ status, title, detail, code })
const sod = (rule: string, p: EffectivePermissions, maker: string | null | undefined) => {
  const v = sodViolation(rule, p.user.id, maker)
  return v ? problem(403, "Segregation of Duties Violation", v, "RBAC_SOD_MAKER_CHECKER_CONFLICT") : null
}
const needCap = (p: EffectivePermissions, cap: string) => (p.capabilities.includes(cap) ? null : problem(403, "Forbidden", `Missing capability ${cap}.`, "RBAC_CAPABILITY_MISSING"))
const limit = (p: EffectivePermissions, amount: number) => {
  const v = approvalLimitViolation(p, amount)
  return v ? problem(403, "Approval ceiling exceeded", v, "RBAC_APPROVAL_LIMIT") : null
}
/** RBAC-008: step-up MFA within 5 minutes for > BDT 500,000. */
export const needsStepUp = (p: EffectivePermissions, amount: number) => {
  if (amount <= STEP_UP_THRESHOLD_BDT) return false
  if (!p.mfa_verified_at) return true
  return Date.now() - new Date(p.mfa_verified_at).getTime() > 5 * 60_000
}

/* ---------------- approvals inbox ---------------- */

export interface ApprovalItem {
  id: string
  kind: string
  rule: string
  cap: string
  title: string
  detail: string
  amount: number | null
  maker: string | null
  at: string
  href: string
  approve: (p: EffectivePermissions) => Problem | null
  reject?: (p: EffectivePermissions) => Problem | null
}

export function pendingApprovals(db: DB, jobIds: Set<string>): ApprovalItem[] {
  const out: ApprovalItem[] = []
  const job = (id: string) => db.jobs.find((j) => j.id === id)
  const party = (id: string | null) => db.parties.find((x) => x.id === id)

  for (const cs of db.cost_sheets.filter((c) => c.status === "PENDING_APPROVAL")) {
    const inq = db.inquiries.find((i) => i.id === cs.inquiry_id)
    out.push({ id: cs.id, kind: "Below-floor margin", rule: "SOD-01", cap: "crm.cost_sheet.approve_discount", title: `${cs.cs_no} — margin ${cs.margin_pct.toFixed(1)}% < floor ${cs.min_margin_pct}%`, detail: `${party(inq?.customer_id ?? null)?.name ?? inq?.lead_name} · ${inq?.commodity}. Reason: ${cs.approval_reason ?? "—"}`, amount: cs.margin_bdt, maker: cs.created_by, at: cs.created_at, href: `/crm/cost-sheets/${cs.id}`, approve: (p) => approveCostSheet(cs.id, p), reject: (p) => rejectCostSheet(cs.id, p) })
  }
  for (const q of db.quotations.filter((x) => x.credit_gate === "BLOCKED")) {
    out.push({ id: q.id, kind: "Credit limit override", rule: "SOD-02", cap: "crm.credit.approve_override", title: `${q.qt_no} — Credit & KYC gate blocked`, detail: `${party(q.customer_id)?.name}: overdue invoices beyond ageing stop-threshold`, amount: q.total_bdt, maker: q.created_by, at: q.sent_at ?? q.valid_until, href: `/crm/quotations/${q.id}`, approve: (p) => overrideCredit(q.id, p) })
  }
  for (const d of db.duty_payments.filter((x) => x.status === "REQUESTED" && jobIds.has(x.job_id))) {
    out.push({ id: d.id, kind: "Duty disbursement (RTGS)", rule: "SOD-03", cap: "customs.duty_payment.approve", title: `${d.dp_no} — ${job(d.job_id)?.job_no}`, detail: `${d.method} via ${d.bank} · C-number ${d.bundle.reg_number}`, amount: d.amount_bdt, maker: d.requested_by, at: d.requested_at, href: `/customs/duty-payments`, approve: (p) => approveDutyPayment(d.id, p), reject: (p) => rejectDutyPayment(d.id, p) })
  }
  for (const b of db.vendor_bills.filter((x) => x.status === "VERIFIED" && jobIds.has(x.job_id))) {
    out.push({ id: b.id, kind: "Vendor payment voucher", rule: "SOD-04", cap: "finance.vendor_bill.approve", title: `${b.bill_no} — ${party(b.vendor_id)?.name}`, detail: `${b.description} · 3-way match ${b.match.rate_card && b.match.execution && b.match.bill ? "✓" : "incomplete"}`, amount: b.net_payable_bdt, maker: b.prepared_by, at: b.prepared_at, href: `/finance/payables`, approve: (p) => approveVendorBill(b.id, p) })
  }
  const tripsWithSubmitted = [...new Set(db.trip_expenses.filter((e) => e.status === "SUBMITTED").map((e) => e.trip_id))]
  for (const tid of tripsWithSubmitted) {
    const t = db.trips.find((x) => x.id === tid)
    if (!t || !t.job_ids.some((j) => jobIds.has(j))) continue
    const ex = db.trip_expenses.filter((e) => e.trip_id === tid && e.status === "SUBMITTED")
    out.push({ id: `exp-${tid}`, kind: "Trip expense settlement", rule: "SOD-04", cap: "transport.expense.approve", title: `${t.trip_no} — ${ex.length} voucher(s)`, detail: `${t.route} · advance ৳${t.driver_advance_bdt.toLocaleString("en-IN")}`, amount: ex.reduce((s, e) => s + e.amount_bdt, 0), maker: ex[0].submitted_by, at: ex[0].submitted_at, href: `/transport/expenses`, approve: (p) => approveTripExpenses(tid, p) })
  }
  for (const cn of db.credit_notes.filter((x) => x.status === "PENDING_APPROVAL")) {
    const inv = db.invoices.find((i) => i.id === cn.invoice_id)
    out.push({ id: cn.id, kind: "Credit note (Mushak)", rule: "SOD-05", cap: "finance.credit_note.approve", title: `${cn.cn_no} against ${inv?.mushak_serial ?? inv?.inv_no}`, detail: cn.reason, amount: cn.amount_bdt + cn.vat_bdt, maker: cn.requested_by, at: cn.requested_at, href: `/finance/invoices/${cn.invoice_id}`, approve: (p) => approveCreditNote(cn.id, p) })
  }
  for (const jc of db.job_costs) {
    if (!jobIds.has(jc.job_id)) continue
    for (const l of jc.lines.filter((x) => x.status === "OVERRUN_PENDING_APPROVAL")) {
      out.push({ id: `ovr-${jc.job_id}-${l.category}`, kind: "Cost overrun", rule: "FR-FIN-002", cap: "finance.overrun.approve", title: `${job(jc.job_id)?.job_no} — ${l.category.replace(/_/g, " ").toLowerCase()}`, detail: `Estimated ৳${l.estimated_bdt.toLocaleString("en-IN")} → actual ৳${l.actual_bdt.toLocaleString("en-IN")}`, amount: l.actual_bdt - l.estimated_bdt, maker: job(jc.job_id)?.assigned.ops ?? null, at: job(jc.job_id)?.opened_at ?? "", href: `/finance/job-costing/${jc.job_id}`, approve: (p) => approveOverrun(jc.job_id, l.category, p) })
    }
    if (jc.close_requested_by && job(jc.job_id)?.status !== "CLOSED") {
      out.push({ id: `close-${jc.job_id}`, kind: "Final job closing", rule: "SOD-06", cap: "finance.job.close", title: `${job(jc.job_id)?.job_no} — close readiness submitted`, detail: "Operations has submitted the job for financial lock", amount: null, maker: jc.close_requested_by, at: jc.close_requested_at ?? "", href: `/finance/closing?job=${jc.job_id}`, approve: (p) => closeJob(jc.job_id, p) })
    }
  }
  for (const cc of db.cycle_counts.filter((c) => c.status === "WRITE_OFF_PENDING")) {
    out.push({ id: cc.id, kind: "Bonded write-off", rule: "SOD-07", cap: "wms.writeoff.approve", title: `${cc.cc_no} — variance write-off`, detail: `${cc.reason} · approvals: WH ${cc.approvals.warehouse_mgr ? "✓" : "…"} / Compliance ${cc.approvals.compliance ? "✓" : "…"} / Mgmt ${cc.approvals.management ? "✓" : "…"}`, amount: null, maker: cc.counted_by, at: cc.scheduled_on, href: `/warehouse/cycle-counts`, approve: (p) => approveWriteoff(cc.id, p) })
  }
  for (const pr of db.payroll_runs.filter((r) => r.status === "PENDING_APPROVAL")) {
    out.push({ id: pr.id, kind: "Payroll disbursement", rule: "Maker-checker", cap: "finance.vendor_bill.approve", title: `Payroll ${pr.period} — ${pr.lines.length} employees`, detail: "Bank disbursement file ready after approval", amount: pr.totals.net, maker: pr.prepared_by, at: `${pr.period}-28T04:00:00.000Z`, href: `/hr`, approve: (p) => approvePayroll(pr.id, p) })
  }
  for (const inv of db.invoices.filter((i) => i.status === "DRAFT" && jobIds.has(i.job_id))) {
    out.push({ id: inv.id, kind: "Invoice finalization", rule: "FR-FIN-004", cap: "finance.invoice.finalize", title: `${inv.inv_no} — ${party(inv.customer_id)?.name}`, detail: "Allocates the gapless Mushak 6.3 serial on finalization", amount: inv.totals.grand, maker: inv.created_by, at: inv.created_at, href: `/finance/invoices/${inv.id}`, approve: (p) => finalizeInvoice(inv.id, p) })
  }
  return out.sort((a, b) => b.at.localeCompare(a.at))
}

/* ---------------- actions ---------------- */

export function approveCostSheet(id: string, p: EffectivePermissions) {
  const cs = getDB().cost_sheets.find((c) => c.id === id)!
  const err = needCap(p, "crm.cost_sheet.approve_discount") ?? sod("SOD-01", p, cs.created_by)
  if (err) return err
  mutate((d) => {
    const x = d.cost_sheets.find((c) => c.id === id)!
    x.status = "APPROVED"
    x.approved_by = p.user.id
    x.approved_at = nowISO()
  }, { actor_id: p.user.id, action: "CRM.COST_SHEET.APPROVE_DISCOUNT", entity: "crm.cost_sheets", entity_ref: cs.cs_no, before: { status: cs.status }, after: { status: "APPROVED" }, reason_code: "SOD-01" })
  return null
}
export function rejectCostSheet(id: string, p: EffectivePermissions) {
  const cs = getDB().cost_sheets.find((c) => c.id === id)!
  const err = needCap(p, "crm.cost_sheet.approve_discount")
  if (err) return err
  mutate((d) => {
    d.cost_sheets.find((c) => c.id === id)!.status = "REJECTED"
  }, { actor_id: p.user.id, action: "CRM.COST_SHEET.REJECT", entity: "crm.cost_sheets", entity_ref: cs.cs_no })
  return null
}

export function overrideCredit(id: string, p: EffectivePermissions) {
  const q = getDB().quotations.find((x) => x.id === id)!
  const err = needCap(p, "crm.credit.approve_override") ?? sod("SOD-02", p, q.created_by)
  if (err) return err
  if (!q.customer_id) return problem(409, "Lead has no customer account", "A credit override needs a customer on file. Create the customer from the lead first.", "CUSTOMER_REQUIRED")
  mutate((d) => {
    d.quotations.find((x) => x.id === id)!.credit_gate = "OVERRIDDEN"
  }, { actor_id: p.user.id, action: "CRM.CREDIT.OVERRIDE", entity: "crm.quotations", entity_ref: q.qt_no, before: { credit_gate: "BLOCKED" }, after: { credit_gate: "OVERRIDDEN" }, reason_code: "SOD-02" })
  return null
}

function setStage(d: DB, jobId: string, stage: JobStage, step: number) {
  const j = d.jobs.find((x) => x.id === jobId)!
  j.stage = stage
  j.step = step
}

export function approveDutyPayment(id: string, p: EffectivePermissions) {
  const dp = getDB().duty_payments.find((x) => x.id === id)!
  const err = needCap(p, "customs.duty_payment.approve") ?? sod("SOD-03", p, dp.requested_by) ?? limit(p, dp.amount_bdt)
  if (err) return err
  if (needsStepUp(p, dp.amount_bdt)) return problem(401, "Step-up MFA required", "Re-verify your authenticator within 5 minutes to approve disbursements above BDT 500,000 (RBAC-008).", "MFA_STEP_UP_REQUIRED")
  mutate((d) => {
    const x = d.duty_payments.find((y) => y.id === id)!
    x.status = "PAID"
    x.approved_by = p.user.id
    x.approved_at = nowISO()
    x.rtgs_ref = `RTGS${String(Math.floor(Math.random() * 1e8)).padStart(8, "0")}`
    x.gl_posted = true
    const gd = d.declarations.find((g) => g.id === x.declaration_id)
    if (gd) gd.status = "PAID"
    setStage(d, x.job_id, "DUTY_PAID", 14)
    const jc = d.job_costs.find((c) => c.job_id === x.job_id)
    const line = jc?.lines.find((l) => l.category === "CUSTOMS_DUTY")
    if (line) line.actual_bdt = x.amount_bdt
  }, { actor_id: p.user.id, action: "CUSTOMS.DUTY_PAYMENT.APPROVE_RTGS", entity: "customs.duty_payments", entity_ref: dp.dp_no, before: { status: dp.status }, after: { status: "PAID", gl: "Job-scoped reimbursable advance" }, reason_code: "SOD-03;MFA_STEP_UP_OK" })
  return null
}
export function rejectDutyPayment(id: string, p: EffectivePermissions) {
  const dp = getDB().duty_payments.find((x) => x.id === id)!
  const err = needCap(p, "customs.duty_payment.approve")
  if (err) return err
  mutate((d) => {
    d.duty_payments.find((y) => y.id === id)!.status = "REJECTED"
  }, { actor_id: p.user.id, action: "CUSTOMS.DUTY_PAYMENT.REJECT", entity: "customs.duty_payments", entity_ref: dp.dp_no })
  return null
}

export function requestDutyPayment(declarationId: string, p: EffectivePermissions) {
  const db = getDB()
  const gd = db.declarations.find((g) => g.id === declarationId)!
  const err = needCap(p, "customs.duty_payment.request")
  if (err) return err
  if (!gd.duty) return problem(422, "No assessment", "Declaration has no assessed duty.", "VALIDATION")
  if (db.duty_payments.some((x) => x.declaration_id === declarationId && x.status !== "REJECTED")) return problem(409, "Duplicate request", "An active duty payment request already exists (Idempotency-Key).", "IDEMPOTENCY_CONFLICT")
  const n = Math.max(...db.duty_payments.map((x) => Number(x.dp_no.slice(-4)))) + 1
  mutate((d) => {
    d.duty_payments.push({ id: crypto.randomUUID(), dp_no: `DP-2026-${String(n).padStart(4, "0")}`, job_id: gd.job_id, declaration_id: gd.id, amount_bdt: gd.duty!.total, method: "RTGS", bank: "Sonali Bank, Custom House Branch", rtgs_ref: null, notification_mobile: "+8801711000457", bundle: { customs_office_code: gd.customs_office_code, reg_year: gd.reg_year, reg_number: gd.c_number, declarant_code: gd.declarant_code, assessed_amount: gd.duty!.total, mobile: "+8801711000457" }, requested_by: p.user.id, requested_at: nowISO(), approved_by: null, approved_at: null, status: "REQUESTED", gl_posted: false, interest_accrued_bdt: 0 })
  }, { actor_id: p.user.id, action: "CUSTOMS.DUTY_PAYMENT.REQUEST", entity: "customs.duty_payments", entity_ref: gd.c_number })
  return null
}

export function approveVendorBill(id: string, p: EffectivePermissions) {
  const b = getDB().vendor_bills.find((x) => x.id === id)!
  const err = needCap(p, "finance.vendor_bill.approve") ?? sod("SOD-04", p, b.prepared_by) ?? limit(p, b.net_payable_bdt)
  if (err) return err
  if (needsStepUp(p, b.net_payable_bdt)) return problem(401, "Step-up MFA required", "Re-verify your authenticator to approve payments above BDT 500,000 (RBAC-008).", "MFA_STEP_UP_REQUIRED")
  const jc = getDB().job_costs.find((c) => c.job_id === b.job_id)
  if (jc?.lines.some((l) => l.status === "OVERRUN_PENDING_APPROVAL")) return problem(409, "Cost overrun pending", "A cost line on this job is above tolerance. Approve the overrun first (Approve overrun on this row, or the job’s cost sheet); vendor settlement is held until then (FR-FIN-002).", "OVERRUN_PENDING")
  if (!(b.match.rate_card && b.match.execution && b.match.bill)) return problem(422, "Three-way match incomplete", "Rate card ↔ execution (trip/POD/gate pass) ↔ vendor bill must all match (FR-FIN-007).", "THREE_WAY_MATCH")
  mutate((d) => {
    const x = d.vendor_bills.find((y) => y.id === id)!
    x.status = "APPROVED"
    x.approved_by = p.user.id
  }, { actor_id: p.user.id, action: "FINANCE.VENDOR_BILL.APPROVE", entity: "finance.vendor_bills", entity_ref: b.bill_no, reason_code: "SOD-04" })
  return null
}
/** Why a vendor bill can't move on yet, so the screen can say so before the click. */
export function vendorBillBlocker(db: DB, b: VendorBill): { kind: "TRIPS"; text: string } | { kind: "OVERRUN"; text: string; categories: string[] } | null {
  if (b.status === "RECEIVED") {
    const open = b.trip_ids.map((t) => db.trips.find((x) => x.id === t)).filter((t) => t && t.status !== "DELIVERED" && t.status !== "CANCELLED")
    if (open.length) return { kind: "TRIPS", text: `Waiting for POD: ${open.map((t) => `${t!.trip_no} (${t!.status.toLowerCase().replace("_", " ")})`).join(", ")}` }
  }
  if (b.status === "VERIFIED") {
    const lines = db.job_costs.find((c) => c.job_id === b.job_id)?.lines.filter((l) => l.status === "OVERRUN_PENDING_APPROVAL") ?? []
    if (lines.length) return { kind: "OVERRUN", text: `Cost overrun on ${lines.map((l) => l.category.replace(/_/g, " ").toLowerCase()).join(", ")}`, categories: lines.map((l) => l.category) }
  }
  return null
}

/** Approve every pending overrun line on a job (one click from Payables). */
export function approveJobOverruns(jobId: string, p: EffectivePermissions) {
  const jc = getDB().job_costs.find((c) => c.job_id === jobId)
  for (const l of jc?.lines.filter((x) => x.status === "OVERRUN_PENDING_APPROVAL") ?? []) {
    const e = approveOverrun(jobId, l.category, p)
    if (e) return e
  }
  return null
}

export function verifyVendorBill(id: string, p: EffectivePermissions) {
  const b = getDB().vendor_bills.find((x) => x.id === id)!
  const err = needCap(p, "finance.vendor_bill.prepare")
  if (err) return err
  const db = getDB()
  const open = b.trip_ids.map((t) => db.trips.find((x) => x.id === t)).filter((t) => t && t.status !== "DELIVERED" && t.status !== "CANCELLED")
  if (open.length) return problem(422, "Execution not evidenced", `${open.map((t) => `${t!.trip_no} is ${t!.status.toLowerCase().replace("_", " ")}`).join("; ")}. A trip bill matches only after POD (FR-FIN-007).`, "THREE_WAY_MATCH")
  mutate((d) => {
    const x = d.vendor_bills.find((y) => y.id === id)!
    x.status = "VERIFIED"
    x.prepared_by = p.user.id
    x.match.execution = true
  }, { actor_id: p.user.id, action: "FINANCE.VENDOR_BILL.VERIFY", entity: "finance.vendor_bills", entity_ref: b.bill_no })
  return null
}
export function payVendorBill(id: string, p: EffectivePermissions) {
  const b = getDB().vendor_bills.find((x) => x.id === id)!
  const err = needCap(p, "finance.vendor_bill.approve")
  if (err) return err
  const n = getDB().vendor_bills.filter((x) => x.voucher_no).length + 400
  mutate((d) => {
    const x = d.vendor_bills.find((y) => y.id === id)!
    x.status = "PAID"
    x.voucher_no = `PV-2026-${String(n).padStart(4, "0")}`
  }, { actor_id: p.user.id, action: "FINANCE.PAYMENT_VOUCHER.ISSUE", entity: "finance.payment_vouchers", entity_ref: b.bill_no })
  return null
}

export function approveTripExpenses(tripId: string, p: EffectivePermissions) {
  const db = getDB()
  const ex = db.trip_expenses.filter((e) => e.trip_id === tripId && e.status === "SUBMITTED")
  const err = needCap(p, "transport.expense.approve") ?? sod("SOD-04", p, ex[0]?.submitted_by)
  if (err) return err
  const missing = ex.filter((e) => !e.voucher_photo && e.category !== "MISC")
  if (missing.length) return problem(422, "Voucher photo missing", "Mandatory voucher photo upload (FR-TRN-004).", "VOUCHER_REQUIRED")
  mutate((d) => {
    d.trip_expenses.filter((e) => e.trip_id === tripId && e.status === "SUBMITTED").forEach((e) => {
      e.status = "APPROVED"
      e.approved_by = p.user.id
    })
    const t = d.trips.find((x) => x.id === tripId)!
    if (t.status === "DELIVERED") t.advance_settled = true
  }, { actor_id: p.user.id, action: "TRANSPORT.EXPENSE.SETTLE", entity: "transport.trip_expenses", entity_ref: db.trips.find((t) => t.id === tripId)?.trip_no ?? tripId, reason_code: "SOD-04" })
  return null
}

export function approveCreditNote(id: string, p: EffectivePermissions) {
  const cn = getDB().credit_notes.find((x) => x.id === id)!
  const err = needCap(p, "finance.credit_note.approve") ?? sod("SOD-05", p, cn.requested_by)
  if (err) return err
  mutate((d) => {
    const x = d.credit_notes.find((y) => y.id === id)!
    x.status = "APPROVED"
    x.approved_by = p.user.id
    const inv = d.invoices.find((i) => i.id === x.invoice_id)
    if (inv) inv.adjust_bdt = (inv.adjust_bdt ?? 0) + (x.type === "CREDIT" ? -1 : 1) * (x.amount_bdt + x.vat_bdt)
  }, { actor_id: p.user.id, action: "FINANCE.CREDIT_NOTE.APPROVE", entity: "finance.credit_debit_notes", entity_ref: cn.cn_no, reason_code: "SOD-05;MFA" })
  return null
}

export function approveOverrun(jobId: string, category: string, p: EffectivePermissions) {
  const err = needCap(p, "finance.overrun.approve")
  if (err) return err
  const jc = getDB().job_costs.find((c) => c.job_id === jobId)!
  const line = jc.lines.find((l) => l.category === category)!
  const lim = limit(p, line.actual_bdt - line.estimated_bdt)
  if (lim) return lim
  mutate((d) => {
    const l = d.job_costs.find((c) => c.job_id === jobId)!.lines.find((x) => x.category === category)!
    l.status = "APPROVED"
    l.approved_by = p.user.id
  }, { actor_id: p.user.id, action: "FINANCE.OVERRUN.APPROVE", entity: "finance.job_cost_sheets", entity_ref: `${getDB().jobs.find((j) => j.id === jobId)?.job_no}:${category}` })
  return null
}

export function requestClose(jobId: string, p: EffectivePermissions) {
  const err = needCap(p, "finance.job.close_request")
  if (err) return err
  mutate((d) => {
    const jc = d.job_costs.find((c) => c.job_id === jobId)!
    jc.close_requested_by = p.user.id
    jc.close_requested_at = nowISO()
  }, { actor_id: p.user.id, action: "JOB.CLOSE.REQUEST", entity: "jobs.shipment_jobs", entity_ref: getDB().jobs.find((j) => j.id === jobId)?.job_no ?? jobId })
  return null
}

export function closeJob(jobId: string, p: EffectivePermissions) {
  const db = getDB()
  const jc = db.job_costs.find((c) => c.job_id === jobId)!
  const err = needCap(p, "finance.job.close") ?? sod("SOD-06", p, jc.close_requested_by)
  if (err) return err
  const job = db.jobs.find((j) => j.id === jobId)!
  const failing = closingChecks(db, job).filter((c) => !c.ok)
  if (failing.length) return problem(409, "Closing pre-flight failed", failing.map((c) => c.label).join("; "), "JOB_CLOSE_PREFLIGHT")
  mutate((d) => {
    const j = d.jobs.find((x) => x.id === jobId)!
    j.stage = "CLOSED"
    j.status = "CLOSED"
    j.step = 30
    j.closed_at = nowISO()
  }, { actor_id: p.user.id, action: "FINANCE.JOB.CLOSE", entity: "jobs.shipment_jobs", entity_ref: job.job_no, before: { status: "ACTIVE" }, after: { status: "CLOSED", worm_archived: true }, reason_code: "SOD-06" })
  return null
}

/** Which of the three write-off sign-offs this user gives. With roles off, Super Admin fills them in order. */
export function writeoffSlot(cc: Pick<CycleCount, "approvals">, p: EffectivePermissions): keyof CycleCount["approvals"] {
  if (!ROLES_ENFORCED) return (["warehouse_mgr", "compliance", "management"] as const).find((k) => !cc.approvals[k]) ?? "management"
  return p.role.id === "management" ? "management" : p.role.id === "doc_compliance" ? "compliance" : "warehouse_mgr"
}

export function approveWriteoff(id: string, p: EffectivePermissions) {
  const cc = getDB().cycle_counts.find((c) => c.id === id)!
  const err = needCap(p, "wms.writeoff.approve")
  if (err) return err
  // SOD-07: Warehouse Manager + Compliance + Management, each a different person from the counter
  const slot = writeoffSlot(cc, p)
  if (cc.approvals[slot]) return problem(409, "Already approved", `The ${slot.replace("_", " ")} approval is already recorded; the remaining approvers must sign off (SOD-07).`, "SOD_PENDING_OTHERS")
  if (slot !== "warehouse_mgr") {
    const v = sod("SOD-07", p, cc.counted_by)
    if (v) return v
  }
  mutate((d) => {
    const x = d.cycle_counts.find((c) => c.id === id)!
    x.approvals[slot] = p.user.id
    if (x.approvals.warehouse_mgr && x.approvals.compliance && x.approvals.management) {
      x.status = "RECONCILED"
      for (const l of x.lines) {
        const lot = d.inventory_lots.find((i) => i.id === l.lot_id)
        if (lot) lot.qty_on_hand = l.counted_qty
      }
    }
  }, { actor_id: p.user.id, action: `WMS.WRITEOFF.APPROVE_${slot.toUpperCase()}`, entity: "wms.cycle_counts", entity_ref: cc.cc_no, reason_code: "SOD-07" })
  return null
}

export function approvePayroll(id: string, p: EffectivePermissions) {
  const pr = getDB().payroll_runs.find((r) => r.id === id)!
  if (!actsAs(p, "finance_controller", "management")) return problem(403, "Forbidden", "Payroll disbursement is approved by the Finance Controller.", "RBAC_CAPABILITY_MISSING")
  const err = sod("SOD-04", p, pr.prepared_by)
  if (err) return err
  mutate((d) => {
    const x = d.payroll_runs.find((r) => r.id === id)!
    x.status = "APPROVED"
    x.approved_by = p.user.id
  }, { actor_id: p.user.id, action: "HR.PAYROLL.APPROVE", entity: "fleet_hr.payroll_runs", entity_ref: pr.period })
  return null
}

/** FR-FIN-004/DATA-005: gapless Mushak 6.3 serial per BIN/branch per fiscal year, allocated at finalization. */
export function nextMushakSerial(db: DB, branchId: string) {
  const br = reference.branches.find((b) => b.id === branchId)!
  const fy = "2026-27"
  const prefix = `${br.mushak_prefix}/${fy}/`
  const last = Math.max(0, ...db.invoices.filter((i) => i.mushak_serial?.startsWith(prefix)).map((i) => Number(i.mushak_serial!.slice(prefix.length))))
  return `${prefix}${String(last + 1).padStart(6, "0")}`
}

export function finalizeInvoice(id: string, p: EffectivePermissions) {
  const db = getDB()
  const inv = db.invoices.find((i) => i.id === id)!
  const err = needCap(p, "finance.invoice.finalize") ?? sod("SOD-05", p, inv.created_by)
  if (err) return err
  if (inv.status === "FINALIZED") return problem(409, "Already finalized", "Finalized invoices are immutable; issue a credit/debit note instead (FR-FIN-005).", "INVOICE_IMMUTABLE")
  const buyer = db.parties.find((x) => x.id === inv.customer_id)
  if (inv.totals.grand > 25000 && !buyer?.bin_no) return problem(422, "Buyer BIN required", "Buyer BIN is mandatory above Tk 25,000 (Rule 40(1)).", "MUSHAK_BUYER_BIN")
  if (inv.section_a.some((l) => !l.receipt_ref)) return problem(422, "Receipts missing", "Every reimbursable line must link a verified receipt (FR-FIN-003).", "SPLIT_INVOICE_RECEIPT")
  const serial = nextMushakSerial(db, inv.branch_id)
  const job = db.jobs.find((j) => j.id === inv.job_id)!
  mutate((d) => {
    const x = d.invoices.find((i) => i.id === id)!
    x.status = "FINALIZED"
    x.mushak_serial = serial
    x.issued_at = nowISO()
    x.finalized_by = p.user.id
    x.pdf_archived = true
    const cust = d.parties.find((c) => c.id === x.customer_id)
    x.due_date = new Date(Date.now() + (cust?.payment_terms_days ?? 30) * 86400000).toISOString().slice(0, 10)
    if (!["BILLED", "CLOSED"].includes(job.stage)) setStage(d, job.id, "BILLED", 28)
  }, { actor_id: p.user.id, action: "FINANCE.INVOICE.FINALIZE", entity: "finance.invoices", entity_ref: inv.inv_no, before: { status: "DRAFT", mushak_serial: null }, after: { status: "FINALIZED", mushak_serial: serial }, reason_code: "IDEMPOTENCY_KEY_OK" })
  return null
}

export function waiveDiscrepancy(jobId: string, reason: string, p: EffectivePermissions) {
  const err = needCap(p, "jobs.discrepancy.waive")
  if (err) return err
  if (reason.trim().length < 10) return problem(422, "Justification required", "A documented justification (≥ 10 characters) is required to waive a discrepancy (FR-JOB-005).", "VALIDATION")
  const job = getDB().jobs.find((j) => j.id === jobId)!
  mutate((d) => {
    const v = d.document_verifications.find((x) => x.job_id === jobId)!
    v.result = "WAIVED"
    v.waiver_reason = reason
    v.waived_by = p.user.id
    d.jobs.find((j) => j.id === jobId)!.discrepancy_open = false
  }, { actor_id: p.user.id, action: "JOBS.DISCREPANCY.WAIVE", entity: "jobs.document_verifications", entity_ref: job.job_no, after: { reason } })
  return null
}

export function canFileGD(db: DB, job: Job) {
  if (job.discrepancy_open) return "DISCREPANCY_OPEN flag blocks Goods Declaration filing until resolved or waived (FR-JOB-005)."
  if (db.arrival_notices.some((a) => a.job_id === job.id && a.igm_amendment_needed)) return "IGM and B/L disagree: the shipping line must amend the IGM before lodgement (FR-FRT-007)."
  const perms = db.bsw_permits.filter((x) => x.job_id === job.id)
  if (perms.some((x) => x.status !== "APPROVED")) return "Required BSW permits are not yet approved (FR-JOB-006/007)."
  return null
}
