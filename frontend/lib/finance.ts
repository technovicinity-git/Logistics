"use client"

/* Module 7 domain logic: live job costing with overrun tolerance, split
 * Mushak 6.3 invoice drafting, money receipts, credit/debit notes, claims and
 * the derived double-entry ledger (FR-FIN-001…010). Approvals that need a
 * second person (finalize, CN approve, vendor approve, close) live in
 * workflow.ts next to the SoD rules. */
import { getDB, mutate, newId, nowISO } from "./store"
import type { DB } from "./seed"
import type { EffectivePermissions } from "./rbac"
import type { Invoice, InvoiceLineA, InvoiceLineB } from "./types"
import type { Problem } from "./workflow"

const problem = (status: number, title: string, detail: string, code: string): Problem => ({ status, title, detail, code })
const needCap = (p: EffectivePermissions, ...caps: string[]) => (caps.some((c) => p.capabilities.includes(c)) ? null : problem(403, "Forbidden", `Missing capability ${caps.join(" or ")}.`, "RBAC_CAPABILITY_MISSING"))
const r2 = (n: number) => Math.round(n * 100) / 100

export const COST_BUCKETS = ["FREIGHT", "PORT_TERMINAL", "CUSTOMS_DUTY", "TRANSPORT", "WAREHOUSING", "LABOR", "DEMURRAGE_DETENTION", "MISC"] as const

export const BUCKET_LABEL: Record<string, string> = { FREIGHT: "Freight", PORT_TERMINAL: "Port / terminal", CUSTOMS_DUTY: "Customs duty & taxes", TRANSPORT: "Transport", WAREHOUSING: "Warehousing", LABOR: "Labour", DEMURRAGE_DETENTION: "Demurrage / detention", MISC: "Miscellaneous" }

/** FR-FIN-002 tolerance: > 5 % or > BDT 10,000 over estimate, or any unbudgeted demurrage/detention. */
export const TOLERANCE = { pct: 5, bdt: 10_000 }
export function isOverrun(category: string, estimated: number, actual: number) {
  if (category === "DEMURRAGE_DETENTION" && estimated === 0 && actual > 0) return true
  const over = actual - estimated
  return over > 0 && (over > estimated * (TOLERANCE.pct / 100) || over > TOLERANCE.bdt)
}

/** Accrue an actual cost against a job bucket (vendor bill, voucher, duty challan). */
export function recordActualCost(jobId: string, category: string, amount: number, note: string, p: EffectivePermissions) {
  const err = needCap(p, "finance.vendor_bill.prepare", "finance.invoice.create")
  if (err) return err
  if (!(amount > 0)) return problem(422, "Amount required", "Enter a positive amount in BDT.", "VALIDATION")
  if (!note.trim()) return problem(422, "Reference required", "Give the bill, voucher or challan reference.", "VALIDATION")
  const db = getDB()
  const job = db.jobs.find((j) => j.id === jobId)!
  if (job.status === "CLOSED") return problem(409, "Job is closed", "Closed jobs are financially locked.", "JOB_LOCKED")
  const jc = db.job_costs.find((c) => c.job_id === jobId)!
  const line = jc.lines.find((l) => l.category === category)!
  const actual = r2(line.actual_bdt + amount)
  const over = isOverrun(category, line.estimated_bdt, actual)
  mutate((d) => {
    const l = d.job_costs.find((c) => c.job_id === jobId)!.lines.find((x) => x.category === category)!
    l.actual_bdt = actual
    if (over && l.status !== "APPROVED") l.status = "OVERRUN_PENDING_APPROVAL"
  }, { actor_id: p.user.id, action: "FINANCE.COST.ACCRUE", entity: "finance.job_cost_sheets", entity_ref: `${job.job_no}:${category}`, before: { actual: line.actual_bdt }, after: { actual, ref: note, overrun: over } })
  return over && line.status !== "APPROVED" ? ({ status: 202, title: "Overrun flagged", detail: "Line exceeds tolerance and needs overrun approval (Approvals inbox or the job’s cost sheet) before vendors are paid.", code: "OVERRUN_PENDING" } as Problem) : null
}

/** Correct a bucket's actual cost (e.g. an amount accrued by mistake). Audited with before/after and the reason. */
export function correctActualCost(jobId: string, category: string, newActual: number, reason: string, p: EffectivePermissions) {
  const err = needCap(p, "finance.vendor_bill.prepare", "finance.invoice.create")
  if (err) return err
  if (!(newActual >= 0)) return problem(422, "Amount required", "The corrected actual can’t be negative.", "VALIDATION")
  if (reason.trim().length < 10) return problem(422, "Reason required", "Explain the correction (at least 10 characters).", "VALIDATION")
  const db = getDB()
  const job = db.jobs.find((j) => j.id === jobId)!
  if (job.status === "CLOSED") return problem(409, "Job is closed", "Closed jobs are financially locked.", "JOB_LOCKED")
  const line = db.job_costs.find((c) => c.job_id === jobId)!.lines.find((l) => l.category === category)!
  const actual = r2(newActual)
  if (actual === line.actual_bdt) return problem(422, "Nothing to change", "The corrected amount equals the current actual.", "VALIDATION")
  const over = isOverrun(category, line.estimated_bdt, actual)
  mutate((d) => {
    const l = d.job_costs.find((c) => c.job_id === jobId)!.lines.find((x) => x.category === category)!
    l.actual_bdt = actual
    if (over && l.status !== "APPROVED") l.status = "OVERRUN_PENDING_APPROVAL"
    if (!over && l.status === "OVERRUN_PENDING_APPROVAL") l.status = "OK"
  }, { actor_id: p.user.id, action: "FINANCE.COST.CORRECT", entity: "finance.job_cost_sheets", entity_ref: `${job.job_no}:${category}`, before: { actual: line.actual_bdt }, after: { actual, reason } })
  return over && line.status !== "APPROVED" ? ({ status: 202, title: "Overrun flagged", detail: "The corrected amount is still above tolerance and needs overrun approval.", code: "OVERRUN_PENDING" } as Problem) : null
}

const SERVICE_LABEL: Record<string, string> = {
  "S015.10": "Freight forwarding service",
  "S015.20": "C&F agency commission",
  "S048.00": "Inland transport",
  "S005.20": "Port services",
  "WH-STOR": "Storage & warehousing",
}

export function nextInvoiceNo(db: DB) {
  const n = Math.max(0, ...db.invoices.map((i) => Number(i.inv_no.split("-").pop())))
  return `INV-2026-${String(n + 1).padStart(4, "0")}`
}

/** Jobs that have finished operations but carry no invoice yet (Step 27 queue). */
export function readyToInvoice(db: DB, jobIds: Set<string>) {
  return db.jobs.filter((j) => jobIds.has(j.id) && ["DELIVERED", "SHIPPED"].includes(j.stage) && !db.invoices.some((i) => i.job_id === j.id))
}

/** FR-FIN-003: build a split draft from the frozen cost sheet and recorded actuals. */
export function draftInvoice(jobId: string, p: EffectivePermissions) {
  const err = needCap(p, "finance.invoice.create")
  if (err) return { error: err }
  const db = getDB()
  const job = db.jobs.find((j) => j.id === jobId)!
  if (db.invoices.some((i) => i.job_id === jobId && i.status === "DRAFT")) return { error: problem(409, "Draft exists", "Finish the open draft first.", "IDEMPOTENCY_CONFLICT") }
  const cs = db.cost_sheets.find((c) => c.id === job.cost_sheet_id)
  if (!cs) return { error: problem(422, "No cost sheet", "The job has no frozen cost sheet to bill from.", "VALIDATION") }
  const jc = db.job_costs.find((c) => c.job_id === jobId)
  const gd = db.declarations.find((d) => d.job_id === jobId)
  const dp = db.duty_payments.find((x) => x.job_id === jobId && x.status === "PAID")
  const gp = db.gate_passes.find((g) => g.job_id === jobId)
  const actualOf = (cat: string) => jc?.lines.find((l) => l.category === cat)?.actual_bdt ?? 0

  const section_a: InvoiceLineA[] = cs.lines
    .filter((l) => l.is_reimbursable)
    .map((l) => {
      if (l.category === "CUSTOMS_DUTY") {
        const amt = gd?.duty?.total ?? actualOf("CUSTOMS_DUTY") ?? l.sell_bdt
        return { description: gd ? `Customs duty & taxes — ${gd.gd_type} ${gd.c_number}` : l.description, amount: r2(amt || l.sell_bdt), receipt_ref: dp ? `RTGS ${dp.rtgs_ref ?? dp.dp_no}` : "" }
      }
      if (l.category === "PORT_TERMINAL") return { description: l.description, amount: r2(gp?.port_bill_bdt ?? l.sell_bdt), receipt_ref: gp ? `Port bill ${gp.gp_no}` : "" }
      const a = actualOf(l.category)
      return { description: l.description, amount: r2(a || l.sell_bdt), receipt_ref: a ? "Voucher on file" : "" }
    })
    .filter((l) => l.amount > 0)

  const groups = new Map<string, number>()
  for (const l of cs.lines.filter((x) => !x.is_reimbursable && x.sell_bdt > 0)) {
    const code = l.service_code ?? (l.category === "WAREHOUSING" ? "WH-STOR" : l.category === "TRANSPORT" ? "S048.00" : "S015.20")
    groups.set(code, (groups.get(code) ?? 0) + l.sell_bdt)
  }
  const day = nowISO().slice(0, 10)
  const section_b: InvoiceLineB[] = [...groups].map(([code, amount]) => {
    const sc = db.vat_service_codes.find((v) => v.code === code && v.valid_from <= day && (!v.valid_to || v.valid_to >= day))
    const rate = sc?.vat_rate ?? 15
    return { description: SERVICE_LABEL[code] ?? sc?.description ?? code, service_code: code, amount: r2(amount), vat_rate: rate, vat: r2((amount * rate) / 100) }
  })
  const reimbursable = r2(section_a.reduce((s, l) => s + l.amount, 0))
  const service = r2(section_b.reduce((s, l) => s + l.amount, 0))
  const vat = r2(section_b.reduce((s, l) => s + l.vat, 0))
  const cust = db.parties.find((x) => x.id === job.customer_id)
  const advances = db.money_receipts.filter((m) => m.type === "JOB_ADVANCE" && m.job_id === jobId).reduce((s, m) => s + m.amount_bdt, 0)
  const now = nowISO()
  const inv: Invoice = {
    id: newId(),
    inv_no: nextInvoiceNo(db),
    job_id: jobId,
    customer_id: job.customer_id,
    branch_id: job.branch_id,
    status: "DRAFT",
    mushak_serial: null,
    issued_at: null,
    due_date: null,
    vat_mode: "EXCLUSIVE",
    section_a,
    section_b,
    totals: { reimbursable, service, vat, grand: r2(reimbursable + service + vat) },
    vds_applicable: section_b.some((l) => db.vat_service_codes.find((v) => v.code === l.service_code)?.vds_applicable),
    buyer_bin: cust?.bin_no ?? "",
    paid_bdt: r2(advances),
    created_by: p.user.id,
    created_at: now,
    finalized_by: null,
    pdf_archived: false,
    supply_at: db.pods.find((x) => x.job_id === jobId)?.arrival_at ?? now,
    note: advances ? "Customer job advance auto-settled against this invoice (FR-FIN-006)." : undefined,
  }
  mutate((d) => {
    d.invoices.push(inv)
  }, { actor_id: p.user.id, action: "FINANCE.INVOICE.DRAFT", entity: "finance.invoices", entity_ref: inv.inv_no, after: { grand: inv.totals.grand } })
  return { id: inv.id, error: null }
}

/** Accounts may attach the missing receipt reference on a draft Section A line. */
export function setReceiptRef(invoiceId: string, index: number, ref: string, p: EffectivePermissions) {
  const err = needCap(p, "finance.invoice.create")
  if (err) return err
  const inv = getDB().invoices.find((i) => i.id === invoiceId)!
  if (inv.status !== "DRAFT") return problem(409, "Invoice finalized", "Finalized invoices are immutable (FR-FIN-005).", "INVOICE_IMMUTABLE")
  mutate((d) => {
    d.invoices.find((i) => i.id === invoiceId)!.section_a[index].receipt_ref = ref.trim()
  }, { actor_id: p.user.id, action: "FINANCE.INVOICE.LINK_RECEIPT", entity: "finance.invoices", entity_ref: inv.inv_no, after: { line: index + 1, ref } })
  return null
}

export function nextMrNo(db: DB) {
  const n = Math.max(0, ...db.money_receipts.map((m) => Number(m.mr_no.split("-").pop())))
  return `MR-2026-${String(n + 1).padStart(4, "0")}`
}

/** FR-FIN-006: sequential money receipt, allocated oldest-first across the customer's open invoices. */
export function recordReceipt(input: { customerId: string; amount: number; method: string; reference: string; vds: string; tds: string; invoiceIds: string[] }, p: EffectivePermissions) {
  const err = needCap(p, "finance.receipt.create")
  if (err) return err
  if (!(input.amount > 0)) return problem(422, "Amount required", "Enter the amount received.", "VALIDATION")
  if (!input.reference.trim()) return problem(422, "Instrument reference required", "Cheque / pay order / transfer reference.", "VALIDATION")
  const db = getDB()
  const open = db.invoices
    .filter((i) => input.invoiceIds.includes(i.id) && i.status === "FINALIZED")
    .sort((a, b) => (a.issued_at ?? "").localeCompare(b.issued_at ?? ""))
  if (!open.length) return problem(422, "Select invoices", "Allocate the receipt to at least one finalized invoice.", "VALIDATION")
  const due = open.reduce((s, i) => s + Math.max(0, i.totals.grand + (i.adjust_bdt ?? 0) - i.paid_bdt), 0)
  if (input.amount > due + 0.5) return problem(422, "Over-allocation", `Selected invoices have only ৳${due.toLocaleString("en-IN")} outstanding. Record the balance as a job advance instead.`, "VALIDATION")
  const mr = nextMrNo(db)
  mutate((d) => {
    let left = input.amount
    for (const o of open) {
      const x = d.invoices.find((i) => i.id === o.id)!
      const take = Math.min(left, Math.max(0, x.totals.grand + (x.adjust_bdt ?? 0) - x.paid_bdt))
      x.paid_bdt = r2(x.paid_bdt + take)
      left -= take
    }
    d.money_receipts.unshift({ id: newId(), mr_no: mr, customer_id: input.customerId, invoice_ids: open.map((i) => i.id), amount_bdt: input.amount, method: input.method, reference: input.reference.trim(), received_at: nowISO(), vds_certificate: input.vds.trim() || null, tds_certificate: input.tds.trim() || null, created_by: p.user.id })
  }, { actor_id: p.user.id, action: "FINANCE.RECEIPT.CREATE", entity: "finance.money_receipts", entity_ref: mr, after: { amount: input.amount, invoices: open.map((i) => i.inv_no) } })
  return null
}

/** Record a VDS / TDS certificate received after the payment. */
export function attachCertificate(mrId: string, kind: "vds" | "tds", no: string, p: EffectivePermissions) {
  const err = needCap(p, "finance.receipt.create")
  if (err) return err
  if (!no.trim()) return problem(422, "Certificate number required", "", "VALIDATION")
  const m = getDB().money_receipts.find((x) => x.id === mrId)!
  mutate((d) => {
    const x = d.money_receipts.find((y) => y.id === mrId)!
    if (kind === "vds") x.vds_certificate = no.trim()
    else x.tds_certificate = no.trim()
  }, { actor_id: p.user.id, action: `FINANCE.${kind.toUpperCase()}_CERT.RECEIVED`, entity: "finance.money_receipts", entity_ref: m.mr_no, after: { certificate: no } })
  return null
}

/** FR-FIN-005: post-finalization adjustment only via a linked credit/debit note (approved under SOD-05). */
export function requestNote(invoiceId: string, type: "CREDIT" | "DEBIT", amount: number, reason: string, p: EffectivePermissions) {
  const err = needCap(p, "finance.invoice.create")
  if (err) return err
  const db = getDB()
  const inv = db.invoices.find((i) => i.id === invoiceId)!
  if (inv.status !== "FINALIZED") return problem(409, "Invoice not finalized", "Edit the draft directly; notes apply to finalized invoices only.", "STATE_INVALID")
  if (!(amount > 0)) return problem(422, "Amount required", "Enter the taxable value of the adjustment.", "VALIDATION")
  if (type === "CREDIT" && amount > inv.totals.service) return problem(422, "Exceeds service value", "A credit note can’t exceed the invoice’s Section B taxable value.", "VALIDATION")
  if (reason.trim().length < 5) return problem(422, "Reason required", "Describe why the invoice is being adjusted.", "VALIDATION")
  const prefix = type === "CREDIT" ? "CN" : "DN"
  const n = Math.max(0, ...db.credit_notes.filter((c) => c.cn_no.startsWith(prefix)).map((c) => Number(c.cn_no.split("-").pop())))
  const no = `${prefix}-2026-${String(n + 1).padStart(4, "0")}`
  mutate((d) => {
    d.credit_notes.unshift({ id: newId(), cn_no: no, type, invoice_id: invoiceId, amount_bdt: r2(amount), vat_bdt: r2(amount * 0.15), reason: reason.trim(), status: "PENDING_APPROVAL", requested_by: p.user.id, requested_at: nowISO(), approved_by: null })
  }, { actor_id: p.user.id, action: `FINANCE.${type}_NOTE.REQUEST`, entity: "finance.credit_debit_notes", entity_ref: no, after: { invoice: inv.mushak_serial, amount } })
  return null
}

export function rejectNote(id: string, p: EffectivePermissions) {
  const err = needCap(p, "finance.credit_note.approve")
  if (err) return err
  const cn = getDB().credit_notes.find((x) => x.id === id)!
  mutate((d) => {
    const x = d.credit_notes.find((y) => y.id === id)!
    x.status = "REJECTED"
    x.approved_by = p.user.id
  }, { actor_id: p.user.id, action: "FINANCE.CREDIT_NOTE.REJECT", entity: "finance.credit_debit_notes", entity_ref: cn.cn_no })
  return null
}

/* ---------------- claims & disputes (FR-FIN-010) ---------------- */

export const CLAIM_TYPES = ["CARGO_DAMAGE", "CARGO_SHORTAGE", "MARINE_INSURANCE", "DEMURRAGE_DISPUTE", "DETENTION_REFUND"] as const
export const CLAIM_FLOW = ["OPEN", "SURVEY", "SUBMITTED", "NEGOTIATION", "SETTLED", "REJECTED", "WITHDRAWN"] as const

export function openClaim(input: { jobId: string; type: string; counterparty: string; amount: number; note: string }, p: EffectivePermissions) {
  const err = needCap(p, "finance.claim.manage")
  if (err) return err
  if (!input.counterparty.trim()) return problem(422, "Counterparty required", "Carrier, insurer, terminal or vendor the claim is against.", "VALIDATION")
  if (!(input.amount > 0)) return problem(422, "Amount required", "Enter the claimed amount.", "VALIDATION")
  const db = getDB()
  const n = Math.max(0, ...db.claims.map((c) => Number(c.claim_no.split("-").pop())))
  const no = `CLM-2026-${String(n + 1).padStart(3, "0")}`
  const now = nowISO()
  const lim = new Date(Date.parse(now) + 3 * 365 * 86400000).toISOString().slice(0, 10)
  mutate((d) => {
    d.claims.unshift({ id: newId(), claim_no: no, job_id: input.jobId, type: input.type, source: "MANUAL", claimed_bdt: input.amount, recovered_bdt: 0, counterparty: input.counterparty.trim(), status: "OPEN", opened_at: now, limitation_date: lim, survey_report: input.note.trim(), correspondence: 0 })
  }, { actor_id: p.user.id, action: "FINANCE.CLAIM.OPEN", entity: "finance.claims", entity_ref: no, after: { type: input.type, amount: input.amount } })
  return null
}

export function updateClaim(id: string, input: { status: string; recovered: number; note: string }, p: EffectivePermissions) {
  const err = needCap(p, "finance.claim.manage")
  if (err) return err
  const c = getDB().claims.find((x) => x.id === id)!
  if (input.recovered < 0 || input.recovered > c.claimed_bdt) return problem(422, "Invalid recovery", "Recovery must be between 0 and the claimed amount.", "VALIDATION")
  mutate((d) => {
    const x = d.claims.find((y) => y.id === id)!
    x.status = input.status
    x.recovered_bdt = input.recovered
    if (input.note.trim()) {
      x.survey_report = `${x.survey_report}\n${nowISO().slice(0, 10)}: ${input.note.trim()}`.trim()
      x.correspondence += 1
    }
  }, { actor_id: p.user.id, action: "FINANCE.CLAIM.UPDATE", entity: "finance.claims", entity_ref: c.claim_no, before: { status: c.status, recovered: c.recovered_bdt }, after: { status: input.status, recovered: input.recovered } })
  return null
}

/* ---------------- general ledger (FR-FIN-008) ---------------- */

export interface JournalLine { account: string; debit: number; credit: number }
export interface Journal { id: string; at: string; ref: string; source: string; narration: string; job_id: string | null; party_id: string | null; branch_id: string | null; lines: JournalLine[] }

export const ACCOUNTS: Record<string, string> = {
  "1100": "Bank — operating",
  "1200": "Accounts receivable",
  "1250": "Disbursements recoverable",
  "1300": "VDS / TDS receivable (certificates)",
  "2100": "Accounts payable",
  "2200": "VAT output (Mushak 9.1)",
  "2210": "VDS payable to NBR",
  "2220": "TDS payable to NBR",
  "4100": "Service revenue",
  "5100": "Direct job cost",
}

/** Derived from the operational records so every posting balances by construction. */
export function journals(db: DB): Journal[] {
  const out: Journal[] = []
  const L = (account: string, debit: number, credit: number): JournalLine => ({ account, debit: r2(debit), credit: r2(credit) })
  for (const d of db.duty_payments.filter((x) => x.status === "PAID")) {
    const job = db.jobs.find((j) => j.id === d.job_id)
    out.push({ id: `dp-${d.id}`, at: d.approved_at ?? d.requested_at, ref: d.dp_no, source: "Duty payment", narration: `Customs duty ${d.bundle.reg_number} via ${d.method}`, job_id: d.job_id, party_id: job?.customer_id ?? null, branch_id: job?.branch_id ?? null, lines: [L("1250", d.amount_bdt, 0), L("1100", 0, d.amount_bdt)] })
  }
  for (const i of db.invoices.filter((x) => x.status === "FINALIZED")) {
    const lines = [L("1200", i.totals.grand, 0), L("1250", 0, i.totals.reimbursable), L("4100", 0, i.totals.service), L("2200", 0, i.totals.vat)].filter((l) => l.debit || l.credit)
    out.push({ id: `inv-${i.id}`, at: i.issued_at ?? i.created_at, ref: i.mushak_serial ?? i.inv_no, source: "Sales invoice", narration: `Mushak 6.3 ${i.inv_no}`, job_id: i.job_id, party_id: i.customer_id, branch_id: i.branch_id, lines })
  }
  for (const c of db.credit_notes.filter((x) => x.status === "APPROVED")) {
    const inv = db.invoices.find((i) => i.id === c.invoice_id)
    const t = c.amount_bdt + c.vat_bdt
    const lines = c.type === "CREDIT" ? [L("4100", c.amount_bdt, 0), L("2200", c.vat_bdt, 0), L("1200", 0, t)] : [L("1200", t, 0), L("4100", 0, c.amount_bdt), L("2200", 0, c.vat_bdt)]
    out.push({ id: `cn-${c.id}`, at: c.requested_at, ref: c.cn_no, source: c.type === "CREDIT" ? "Credit note" : "Debit note", narration: c.reason, job_id: inv?.job_id ?? null, party_id: inv?.customer_id ?? null, branch_id: inv?.branch_id ?? null, lines })
  }
  for (const m of db.money_receipts) {
    const advance = m.type === "JOB_ADVANCE"
    out.push({ id: `mr-${m.id}`, at: m.received_at, ref: m.mr_no, source: advance ? "Job advance" : "Money receipt", narration: `${m.method} ${m.reference}${m.vds_certificate ? ` · VDS ${m.vds_certificate}` : ""}`, job_id: m.job_id ?? null, party_id: m.customer_id, branch_id: null, lines: [L("1100", m.amount_bdt, 0), L("1200", 0, m.amount_bdt)] })
  }
  for (const b of db.vendor_bills.filter((x) => x.status === "APPROVED" || x.status === "PAID")) {
    const job = db.jobs.find((j) => j.id === b.job_id)
    const lines = [L("5100", b.amount_bdt, 0), L("2100", 0, b.net_payable_bdt), L("2220", 0, b.tds_bdt), L("2210", 0, b.vds_bdt)].filter((l) => l.debit || l.credit)
    out.push({ id: `vb-${b.id}`, at: b.prepared_at, ref: b.bill_no, source: "Vendor bill", narration: b.description, job_id: b.job_id, party_id: b.vendor_id, branch_id: job?.branch_id ?? null, lines })
    if (b.status === "PAID") out.push({ id: `pv-${b.id}`, at: b.prepared_at, ref: b.voucher_no ?? b.bill_no, source: "Payment voucher", narration: `Payment ${b.bill_no}`, job_id: b.job_id, party_id: b.vendor_id, branch_id: job?.branch_id ?? null, lines: [L("2100", b.net_payable_bdt, 0), L("1100", 0, b.net_payable_bdt)] })
  }
  return out.sort((a, b) => b.at.localeCompare(a.at))
}

export const balanced = (j: Journal) => Math.abs(j.lines.reduce((s, l) => s + l.debit - l.credit, 0)) < 0.01

/** Small amount → Bangla numerals for the Mushak print (digits only). */
export const bn = (s: string) => s.replace(/[0-9]/g, (d) => "০১২৩৪৫৬৭৮৯"[Number(d)])

/** Hired-transport vendor submits a trip bill through the portal; it enters AP as RECEIVED for 3-way match. */
export function submitVendorBill(input: { tripIds: string[]; vendorRef: string; amount: number }, p: EffectivePermissions) {
  const err = needCap(p, "portal.trip_bill.submit")
  if (err) return err
  if (!input.tripIds.length || !(input.amount > 0) || !input.vendorRef.trim()) return problem(422, "Trips, reference and amount required", "", "VALIDATION")
  const db = getDB()
  const trips = db.trips.filter((t) => input.tripIds.includes(t.id))
  const n = Math.max(0, ...db.vendor_bills.map((b) => Number(b.bill_no.split("-").pop())))
  const no = `VB-2026-${String(n + 1).padStart(4, "0")}`
  const tds = r2(input.amount * 0.05)
  const vds = r2(input.amount * 0.1)
  mutate((d) => {
    d.vendor_bills.unshift({ id: newId(), bill_no: no, vendor_id: p.user.party_id!, vendor_ref: input.vendorRef.trim(), job_id: trips[0].job_ids[0], trip_ids: input.tripIds, description: "Trip hire charges (portal)", amount_bdt: input.amount, tds_bdt: tds, vds_bdt: vds, net_payable_bdt: r2(input.amount - tds - vds), match: { rate_card: true, execution: trips.every((t) => t.status === "DELIVERED"), bill: true }, status: "RECEIVED", prepared_by: p.user.id, prepared_at: nowISO(), approved_by: null, voucher_no: null, received_at: nowISO() })
  }, { actor_id: p.user.id, action: "PORTAL.VENDOR_BILL.SUBMIT", entity: "finance.vendor_bills", entity_ref: no, after: { amount: input.amount } })
  return null
}

/** Overseas agent posts a pre-alert (ETD, vessel, docs couriered) onto the shipment timeline. */
export function postPreAlert(jobId: string, text: string, p: EffectivePermissions) {
  const err = needCap(p, "portal.prealert")
  if (err) return err
  if (text.trim().length < 5) return problem(422, "Message required", "", "VALIDATION")
  const job = getDB().jobs.find((j) => j.id === jobId)!
  mutate((d) => {
    d.tracking_events.unshift({ id: newId(), job_id: jobId, container_no: null, event_type: "SHIPMENT", code: "PREALERT", description: `Agent pre-alert: ${text.trim()}`, location: job.origin, event_time: nowISO(), source: "MANUAL" })
  }, { actor_id: p.user.id, action: "PORTAL.PREALERT", entity: "freight.tracking_events", entity_ref: job.job_no })
  return null
}
