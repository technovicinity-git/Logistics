"use client"

/* Module 1 domain logic: chargeable weight, cost-sheet building, credit & KYC
 * gate, quotation lifecycle and conversion to a Phase 2 job file. */
import { getDB, mutate, newId, nowISO } from "./store"
import type { DB } from "./seed"
import { reference } from "./seed"
import { computeDuty, resolveRates, tariffOn } from "./duty"
import { outstanding } from "./kpi"
import { DEMO_NOW } from "./clock"
import type { EffectivePermissions } from "./rbac"
import type { CostLine, Inquiry, Job, JobDocument, Mode } from "./types"
import type { Problem } from "./workflow"

const problem = (status: number, title: string, detail: string, code: string): Problem => ({ status, title, detail, code })

/** FR-CRM-002: configurable divisors (Air 1 CBM = 166.67 kg; Sea LCL 1 CBM = 1,000 kg W/M). */
export const DIVISORS: Partial<Record<Mode, number>> = { AIR: 166.67, SEA_LCL: 1000 }
export function chargeable(mode: Mode, grossKg: number, cbm: number) {
  const div = DIVISORS[mode]
  if (!div) return { volumetric: null, chargeable: null, basis: "Per container / truck" }
  const volumetric = Math.round(cbm * div * 100) / 100
  const ch = Math.max(grossKg, volumetric)
  return { volumetric, chargeable: ch, basis: ch === grossKg ? "Gross weight" : "Volumetric weight" }
}

/* ---------------- Credit & KYC gate (FR-CRM-007) ---------------- */

export interface GateCheck {
  label: string
  ok: boolean
  detail: string
}
/** Unbilled exposure counts agency service value (+VAT) only: pass-through duty is pre-funded by the customer. */
function unbilledService(db: DB, csId: string) {
  const cs = db.cost_sheets.find((x) => x.id === csId)
  return (cs?.lines ?? []).filter((l) => !l.is_reimbursable).reduce((s, l) => s + l.sell_bdt, 0) * 1.15
}

export function creditGate(db: DB, customerId: string | null, estimatedValue: number, direction: "IMPORT" | "EXPORT") {
  const c = db.parties.find((x) => x.id === customerId)
  if (!c) return { ok: false, checks: [{ label: "Customer on file", ok: false, detail: "Lead must be converted to a customer with KYC first" }] as GateCheck[], exposure: 0 }
  const today = DEMO_NOW.toISOString().slice(0, 10)
  const inv = db.invoices.filter((i) => i.customer_id === c.id)
  const ar = inv.reduce((s, i) => s + outstanding(i), 0)
  const activeJobs = db.jobs.filter((j) => j.customer_id === c.id && j.status === "ACTIVE")
  const unbilled = activeJobs.reduce((s, j) => s + (db.invoices.some((i) => i.job_id === j.id && i.status === "FINALIZED") ? 0 : unbilledService(db, j.cost_sheet_id)), 0)
  const advances = db.money_receipts.filter((r) => r.customer_id === c.id && r.type === "JOB_ADVANCE").reduce((s, r) => s + r.amount_bdt, 0)
  const exposure = ar + Math.max(0, unbilled - advances) + estimatedValue
  const overdue = inv.filter((i) => outstanding(i) > 0 && i.due_date && (DEMO_NOW.getTime() - new Date(i.due_date).getTime()) / 86400000 > (c.aging_stop_days ?? 60) - (c.payment_terms_days ?? 0))
  const checks: GateCheck[] = [
    { label: "BIN on file", ok: !!c.bin_no, detail: c.bin_no || "missing" },
    { label: "TIN on file", ok: !!c.tin_no, detail: c.tin_no || "missing" },
    { label: "Trade licence valid", ok: !!c.trade_licence_expiry && c.trade_licence_expiry >= today, detail: c.trade_licence_expiry ? `expires ${c.trade_licence_expiry}` : "missing" },
    direction === "IMPORT" ? { label: "IRC on file", ok: !!c.irc_no, detail: c.irc_no ?? "missing" } : { label: "ERC on file", ok: !!c.erc_no || !c.bonded, detail: c.erc_no ?? "not required" },
    { label: "AR + unbilled + this job ≤ credit limit", ok: exposure <= (c.credit_limit_bdt ?? 0), detail: `৳${Math.round(exposure).toLocaleString("en-IN")} of ৳${(c.credit_limit_bdt ?? 0).toLocaleString("en-IN")}` },
    { label: `No invoice overdue beyond ${c.aging_stop_days} days`, ok: overdue.length === 0, detail: overdue.length ? overdue.map((i) => i.inv_no).join(", ") : "none" },
  ]
  return { ok: checks.every((x) => x.ok), checks, exposure }
}

/* ---------------- inquiries ---------------- */

export function createInquiry(input: Omit<Inquiry, "id" | "inq_no" | "status" | "created_by" | "created_at" | "notes" | "quotation_id" | "volumetric_weight_kg" | "chargeable_weight_kg">, p: EffectivePermissions) {
  if (!p.capabilities.includes("crm.inquiry.create") && !p.capabilities.includes("portal.inquiry.create")) return { error: problem(403, "Forbidden", "Missing crm.inquiry.create", "RBAC_CAPABILITY_MISSING"), id: null }
  const db = getDB()
  const n = Math.max(...db.inquiries.map((i) => Number(i.inq_no.slice(-4)))) + 1
  const ch = chargeable(input.mode, input.gross_weight_kg, input.volume_cbm)
  const id = newId()
  const inq_no = `INQ-2026-${String(n).padStart(4, "0")}`
  mutate((d) => {
    d.inquiries.unshift({ ...input, id, inq_no, status: "NEW", created_by: p.user.id, created_at: nowISO(), notes: null, quotation_id: null, volumetric_weight_kg: ch.volumetric, chargeable_weight_kg: ch.chargeable })
  }, { actor_id: p.user.id, action: "CRM.INQUIRY.CREATE", entity: "crm.inquiries", entity_ref: inq_no })
  return { error: null, id }
}

/** FR-CRM-003/004: assemble an itemized cost sheet from effective rate cards. */
export function buildCostSheet(inquiryId: string, p: EffectivePermissions) {
  if (!p.capabilities.includes("crm.cost_sheet.create")) return { error: problem(403, "Forbidden", "Missing crm.cost_sheet.create (Pricing).", "RBAC_CAPABILITY_MISSING"), id: null }
  const db = getDB()
  const inq = db.inquiries.find((i) => i.id === inquiryId)!
  const fx = db.fx_rates.find((f) => f.currency === "USD" && f.type === "CUSTOMS")?.rate_bdt ?? 122
  const today = DEMO_NOW.toISOString().slice(0, 10)
  const nCont = inq.containers.reduce((s, c) => s + c.count, 0) || 1
  const lines: CostLine[] = []
  const rc = db.rate_cards.filter((r) => r.valid_from <= today && today <= r.valid_to)
  const freight = rc.find((r) => (r.type === "OCEAN_FREIGHT" || r.type === "AIR_FREIGHT") && r.origin === inq.origin && r.destination === inq.destination)
  if (inq.mode !== "LAND") {
    const qty = inq.mode === "AIR" ? inq.chargeable_weight_kg ?? inq.gross_weight_kg : inq.mode === "SEA_LCL" ? inq.volume_cbm : nCont
    const unitUsd = freight ? freight.rate + freight.surcharges.reduce((s, x) => s + x.amount, 0) : inq.mode === "AIR" ? 2.4 : inq.mode === "SEA_LCL" ? 70 : 1700
    const buyUsd = Math.round(unitUsd * qty * 100) / 100
    lines.push({ id: newId(), category: "FREIGHT", description: `${inq.mode === "AIR" ? "Air" : "Ocean"} freight ${inq.origin}→${inq.destination}${freight ? "" : " (no rate card — market estimate)"}`, vendor_id: freight?.vendor_id ?? null, buy_currency: "USD", buy_amount: buyUsd, fx_rate: fx, buy_bdt: Math.round(buyUsd * fx * 100) / 100, sell_bdt: Math.round(buyUsd * fx * 1.12 * 100) / 100, is_reimbursable: false, service_code: "S015.10" })
  }
  if (inq.direction === "IMPORT") {
    const t = tariffOn(db.hs_tariffs, inq.hs_code, today)
    const cust = db.parties.find((c) => c.id === inq.customer_id)
    if (t) {
      const r = resolveRates(t, db.at_rates, cust?.importer_class ?? "COMMERCIAL", today)
      const d = computeDuty({ fob: inq.cargo_value_usd, freight: inq.mode === "AIR" ? (inq.chargeable_weight_kg ?? 0) * 2.4 : nCont * 1000, insurance: null, fx, rates: r })
      lines.push({ id: newId(), category: "CUSTOMS_DUTY", description: `Customs duty & taxes (est., HS ${inq.hs_code}, TTI ${d.tti_pct.toFixed(2)}%)`, vendor_id: null, buy_currency: "BDT", buy_amount: d.total, fx_rate: 1, buy_bdt: d.total, sell_bdt: d.total, is_reimbursable: true, service_code: null })
    }
    lines.push({ id: newId(), category: "PORT_TERMINAL", description: "Port / terminal charges (est.)", vendor_id: null, buy_currency: "BDT", buy_amount: nCont * 16500, fx_rate: 1, buy_bdt: nCont * 16500, sell_bdt: nCont * 16500, is_reimbursable: true, service_code: null })
  }
  lines.push({ id: newId(), category: "CNF_SERVICE", description: "C&F agency service", vendor_id: null, buy_currency: "BDT", buy_amount: 0, fx_rate: 1, buy_bdt: 0, sell_bdt: 18000 + nCont * 4000, is_reimbursable: false, service_code: "S015.20" })
  const port = inq.direction === "IMPORT" ? inq.destination : inq.origin
  const from = ({ BDCGP: "Chattogram Port", BDDAC: "HSIA Cargo Village", BDBEN: "Benapole" } as Record<string, string>)[port]
  const truck = rc.find((r) => r.type === "TRUCKING" && r.origin === from)
  if (truck) lines.push({ id: newId(), category: "TRANSPORT", description: `Inland transport (${truck.origin} → ${truck.destination})`, vendor_id: truck.vendor_id, buy_currency: "BDT", buy_amount: truck.rate * nCont, fx_rate: 1, buy_bdt: truck.rate * nCont, sell_bdt: Math.round(truck.rate * nCont * 1.15), is_reimbursable: false, service_code: "S048.00" })
  const id = newId()
  const n = Math.max(...db.cost_sheets.map((c) => Number(c.cs_no.slice(-4)))) + 1
  const cs_no = `CS-2026-${String(n).padStart(4, "0")}`
  mutate((d) => {
    d.cost_sheets.unshift(recalc({ id, cs_no, inquiry_id: inquiryId, version: 1, lines, total_buy_bdt: 0, total_sell_bdt: 0, margin_bdt: 0, margin_pct: 0, min_margin_pct: 12, status: "DRAFT", created_by: p.user.id, created_at: nowISO(), approved_by: null, approved_at: null, fx_rate_usd: fx }))
    d.inquiries.find((i) => i.id === inquiryId)!.status = "COSTING"
  }, { actor_id: p.user.id, action: "CRM.COST_SHEET.CREATE", entity: "crm.cost_sheets", entity_ref: cs_no })
  return { error: null, id }
}

export function recalc<T extends { lines: CostLine[]; total_buy_bdt: number; total_sell_bdt: number; margin_bdt: number; margin_pct: number }>(cs: T): T {
  const r2 = (n: number) => Math.round(n * 100) / 100
  const taxable = cs.lines.filter((l) => !l.is_reimbursable)
  cs.total_buy_bdt = r2(cs.lines.reduce((s, l) => s + l.buy_bdt, 0))
  cs.total_sell_bdt = r2(cs.lines.reduce((s, l) => s + l.sell_bdt, 0))
  cs.margin_bdt = r2(taxable.reduce((s, l) => s + l.sell_bdt - l.buy_bdt, 0))
  const svc = taxable.reduce((s, l) => s + l.sell_bdt, 0)
  cs.margin_pct = svc ? r2((cs.margin_bdt / svc) * 100) : 0
  return cs
}

export function updateCostLine(csId: string, lineId: string, sell: number, p: EffectivePermissions) {
  const cs = getDB().cost_sheets.find((c) => c.id === csId)!
  if (cs.status !== "DRAFT" && cs.status !== "REJECTED") return problem(409, "Locked", "Only draft cost sheets can be edited.", "STATE_LOCKED")
  mutate((d) => {
    const x = d.cost_sheets.find((c) => c.id === csId)!
    x.lines.find((l) => l.id === lineId)!.sell_bdt = sell
    recalc(x)
  })
  void p
  return null
}

/** FR-CRM-005: block dispatch and route to approval below the margin floor (SOD-01). */
export function submitCostSheet(csId: string, reason: string, p: EffectivePermissions) {
  const cs = getDB().cost_sheets.find((c) => c.id === csId)!
  const below = cs.margin_pct < cs.min_margin_pct
  if (below && reason.trim().length < 5) return problem(422, "Justification required", "Below-floor margin requires a reason for the approver.", "VALIDATION")
  mutate((d) => {
    const x = d.cost_sheets.find((c) => c.id === csId)!
    x.status = below ? "PENDING_APPROVAL" : "APPROVED"
    x.approval_reason = below ? reason : null
    if (!below) {
      x.approved_at = nowISO()
    }
  }, { actor_id: p.user.id, action: below ? "CRM.COST_SHEET.SUBMIT_APPROVAL" : "CRM.COST_SHEET.APPROVE_AUTO", entity: "crm.cost_sheets", entity_ref: cs.cs_no, after: { margin_pct: cs.margin_pct, floor: cs.min_margin_pct } })
  return null
}

/** FR-CRM-006: versioned quotation separating pass-through from taxable fees. */
export function createQuotation(csId: string, p: EffectivePermissions) {
  if (!p.capabilities.includes("crm.quotation.create")) return { error: problem(403, "Forbidden", "Missing crm.quotation.create", "RBAC_CAPABILITY_MISSING"), id: null }
  const db = getDB()
  const cs = db.cost_sheets.find((c) => c.id === csId)!
  if (cs.status !== "APPROVED") return { error: problem(409, "Cost sheet not approved", "Quotation dispatch is blocked until the cost sheet is approved (FR-CRM-005).", "COST_SHEET_NOT_APPROVED"), id: null }
  const inq = db.inquiries.find((i) => i.id === cs.inquiry_id)!
  const prev = db.quotations.filter((q) => q.inquiry_id === inq.id)
  const base = prev[0]?.qt_no.replace(/-v\d+$/, "") ?? `QT-2026-${String(Math.max(...db.quotations.map((q) => Number(q.qt_no.split("-")[2]))) + 1).padStart(4, "0")}`
  const version = prev.length + 1
  const reimb = cs.lines.filter((l) => l.is_reimbursable).reduce((s, l) => s + l.sell_bdt, 0)
  const svc = cs.lines.filter((l) => !l.is_reimbursable).reduce((s, l) => s + l.sell_bdt, 0)
  const cust = db.parties.find((c) => c.id === inq.customer_id)
  const gate = creditGate(db, inq.customer_id, svc * 1.15, inq.direction)
  const id = newId()
  const valid = new Date(DEMO_NOW.getTime() + 14 * 86400000).toISOString().slice(0, 10)
  mutate((d) => {
    d.quotations.unshift({ id, qt_no: `${base}-v${version}`, inquiry_id: inq.id, cost_sheet_id: cs.id, customer_id: inq.customer_id, version, valid_until: valid, payment_terms: `${cust?.payment_terms_days ?? 30} days from invoice`, vat_mode: "EXCLUSIVE", free_time_days: inq.direction === "IMPORT" && inq.mode !== "AIR" ? 14 : null, reimbursable_estimate_bdt: reimb, service_fee_bdt: svc, vat_bdt: Math.round(svc * 15) / 100, total_bdt: Math.round((reimb + svc * 1.15) * 100) / 100, status: "DRAFT", sent_at: null, decided_at: null, work_order_no: null, created_by: p.user.id, credit_gate: gate.ok ? "PASSED" : "BLOCKED" })
    d.inquiries.find((i) => i.id === inq.id)!.quotation_id = id
  }, { actor_id: p.user.id, action: "CRM.QUOTATION.CREATE", entity: "crm.quotations", entity_ref: `${base}-v${version}` })
  return { error: null, id }
}

export function sendQuotation(id: string, p: EffectivePermissions) {
  const q = getDB().quotations.find((x) => x.id === id)!
  if (!p.capabilities.includes("crm.quotation.send")) return problem(403, "Forbidden", "Missing crm.quotation.send", "RBAC_CAPABILITY_MISSING")
  mutate((d) => {
    const x = d.quotations.find((y) => y.id === id)!
    x.status = "SENT"
    x.sent_at = nowISO()
    d.inquiries.find((i) => i.id === x.inquiry_id)!.status = "QUOTED"
  }, { actor_id: p.user.id, action: "CRM.QUOTATION.SEND", entity: "crm.quotations", entity_ref: q.qt_no })
  return null
}

export function markQuotation(id: string, outcome: "WON" | "LOST", workOrder: string, p: EffectivePermissions) {
  const db = getDB()
  const q = db.quotations.find((x) => x.id === id)!
  if (outcome === "WON") {
    if (workOrder.trim().length < 3) return problem(422, "Work order required", "Upload/enter the signed Service Agreement / Work Order number (FR-CRM-008).", "VALIDATION")
    if (q.credit_gate === "BLOCKED") return problem(409, "Credit & KYC gate blocked", "Job opening is blocked until the Finance Controller approves a credit override (SOD-02).", "CREDIT_GATE_BLOCKED")
  }
  mutate((d) => {
    const x = d.quotations.find((y) => y.id === id)!
    x.status = outcome
    x.decided_at = nowISO()
    if (outcome === "WON") {
      x.work_order_no = workOrder
      const cs = d.cost_sheets.find((c) => c.id === x.cost_sheet_id)!
      cs.status = "FROZEN" // Job Cost Baseline
    }
    d.inquiries.find((i) => i.id === x.inquiry_id)!.status = outcome
  }, { actor_id: p.user.id, action: `CRM.QUOTATION.${outcome}`, entity: "crm.quotations", entity_ref: q.qt_no, after: { work_order_no: workOrder || null } })
  return null
}

const DOCS_IMPORT = ["LC_COPY", "PROFORMA_INVOICE", "COMMERCIAL_INVOICE", "PACKING_LIST", "TRANSPORT_DOC", "CERT_OF_ORIGIN", "INSURANCE_COVER", "IRC", "TIN", "BIN"]
const DOCS_EXPORT = ["EXPORT_LC", "COMMERCIAL_INVOICE", "PACKING_LIST", "EXP_FORM", "BOND_UD_UP", "CERT_OF_ORIGIN", "INSPECTION_CERT"]
const ASY: Record<string, string> = { LC_COPY: "LC01", PROFORMA_INVOICE: "PI01", COMMERCIAL_INVOICE: "IN01", PACKING_LIST: "PL01", TRANSPORT_DOC: "BL01", CERT_OF_ORIGIN: "CO01", INSURANCE_COVER: "IC01", IRC: "IR01", TIN: "TN01", BIN: "BN01", EXPORT_LC: "LC02", EXP_FORM: "EX01", BOND_UD_UP: "UD01", INSPECTION_CERT: "IS01" }

/** FR-JOB-003: dynamic checklist keyed to direction, mode and bond status. */
export function checklistFor(direction: "IMPORT" | "EXPORT", bonded: boolean) {
  return direction === "IMPORT" ? DOCS_IMPORT : DOCS_EXPORT.filter((d) => d !== "BOND_UD_UP" || bonded)
}

/** FR-CRM-008 + FR-JOB-001/002/003: one-click conversion into a Phase 2 job file. */
export function convertToJob(quotationId: string, p: EffectivePermissions) {
  if (!p.capabilities.includes("jobs.job.create")) return { error: problem(403, "Forbidden", "Missing jobs.job.create (Operations).", "RBAC_CAPABILITY_MISSING"), id: null }
  const db = getDB()
  const q = db.quotations.find((x) => x.id === quotationId)!
  if (q.status !== "WON") return { error: problem(409, "Quotation not won", "Only WON quotations with a signed work order convert to a job.", "STATE_INVALID"), id: null }
  if (db.jobs.some((j) => j.quotation_id === q.id)) return { error: problem(409, "Already converted", "A job already exists for this quotation (idempotent).", "IDEMPOTENCY_CONFLICT"), id: null }
  const inq = db.inquiries.find((i) => i.id === q.inquiry_id)!
  const cs = db.cost_sheets.find((c) => c.id === q.cost_sheet_id)!
  const cust = db.parties.find((c) => c.id === inq.customer_id)!
  const branch = reference.branches.find((b) => b.id === inq.branch_id)!
  const dirCode = inq.direction === "IMPORT" ? "IMP" : "EXP"
  // Collision-free sequential number (row-locked counter server-side; DATA-005)
  const seq = Math.max(...db.jobs.map((j) => Number(j.job_no.slice(-5)))) + 1
  const job_no = `JOB-${branch.code}-${dirCode}-2026-${String(seq).padStart(5, "0")}`
  const id = newId()
  const pick = (role: string) => db.users.find((u) => u.role_id === role && u.branch_ids.includes(branch.id))?.id ?? db.users.find((u) => u.role_id === role)!.id
  const serviceLines: Job["service_lines"] = ["CNF", "TRANSPORT"]
  if (cs.lines.some((l) => l.category === "FREIGHT")) serviceLines.unshift("FREIGHT")
  if (inq.warehousing) serviceLines.push(inq.bonded ? "BONDED_WAREHOUSING" : "WAREHOUSING")
  const now = nowISO()
  const job: Job = {
    id, job_no, direction: inq.direction, mode: inq.mode, branch_id: branch.id, customer_id: cust.id, inquiry_id: inq.id, quotation_id: q.id, cost_sheet_id: cs.id, work_order_no: q.work_order_no,
    incoterm: inq.incoterm, origin: inq.origin, destination: inq.destination, port_code: inq.direction === "IMPORT" ? inq.destination : inq.origin, commodity: inq.commodity, hs_code: inq.hs_code,
    packages: inq.packages, gross_weight_kg: inq.gross_weight_kg, volume_cbm: inq.volume_cbm, chargeable_weight_kg: inq.chargeable_weight_kg, cargo_value_usd: inq.cargo_value_usd, freight_usd: 0, insurance_usd: 0,
    importer_class: cust.importer_class ?? "COMMERCIAL", service_lines: serviceLines, bonded: inq.bonded, enable_warehousing: inq.warehousing, stage: "OPENED", step: 4, status: "ACTIVE", discrepancy_open: false,
    carrier_id: cs.lines.find((l) => l.category === "FREIGHT")?.vendor_id ?? null, transport_doc_no: null, transport_doc_type: inq.mode === "AIR" ? "AWB" : inq.mode === "LAND" ? "TRUCK_CHALLAN" : "BL", etd: null, eta: null, landed_at: null,
    assigned: { ops: pick("operations"), docs: pick("doc_compliance"), cnf: pick("cnf_agent"), transport: pick("transport_mgr"), accounts: pick("accounts"), sales: q.created_by }, opened_at: now, opened_by: p.user.id, closed_at: null,
    golden_case: null, legal_hold: false, tags: [],
  }
  const docs: JobDocument[] = checklistFor(inq.direction, inq.bonded).map((dt) => ({ id: newId(), job_id: id, doc_type: dt, version: 0, file_name: null, size_kb: null, sha256: null, scan_status: null, asycuda_code: ASY[dt], status: "MISSING", uploaded_by: null, uploaded_at: null }))
  const cats = ["FREIGHT", "PORT_TERMINAL", "CUSTOMS_DUTY", "TRANSPORT", "WAREHOUSING", "LABOR", "DEMURRAGE_DETENTION", "MISC"]
  mutate((d) => {
    d.jobs.unshift(job)
    d.job_documents.push(...docs)
    d.job_costs.push({ job_id: id, lines: cats.map((c) => ({ category: c, estimated_bdt: cs.lines.filter((l) => l.category === c).reduce((s, l) => s + l.buy_bdt, 0), actual_bdt: 0, status: "OK", approved_by: null })), revenue_estimate_bdt: cs.total_sell_bdt, close_requested_by: null, close_requested_at: null })
    const t = tariffOn(d.hs_tariffs, inq.hs_code, now.slice(0, 10))
    for (const agency of t?.permits ?? []) {
      if (inq.direction === "EXPORT" && agency !== "EPB") continue
      d.bsw_permits.push({ id: newId(), job_id: id, agency, permit_type: reference.permit_agencies.find((a) => a.code === agency)?.typical ?? agency, bsw_app_id: "(not yet applied)", submitted_at: now, status: "SUBMITTED", queries: [], approved_at: null, valid_from: null, valid_to: null, asycuda_transmitted: false })
    }
  }, { actor_id: p.user.id, action: "JOB.CREATE_FROM_QUOTATION", entity: "jobs.shipment_jobs", entity_ref: job_no, after: { quotation: q.qt_no, baseline: cs.cs_no } })
  return { error: null, id }
}
