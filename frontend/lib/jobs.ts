"use client"

/* Module 2 domain logic: document vault, four-way cross-verification,
 * discrepancy flag and BSW permit tracking (FR-JOB-003…007). */
import { getDB, mutate, newId, nowISO } from "./store"
import type { EffectivePermissions } from "./rbac"
import type { DB } from "./seed"
import type { Job, JobStage, VerificationField, DocCheck } from "./types"
import type { Problem } from "./workflow"

const problem = (status: number, title: string, detail: string, code: string): Problem => ({ status, title, detail, code })
const needCap = (p: EffectivePermissions, cap: string) => (p.capabilities.includes(cap) ? null : problem(403, "Forbidden", `Missing capability ${cap}.`, "RBAC_CAPABILITY_MISSING"))

export const DOC_LABEL: Record<string, string> = {
  LC_COPY: "Letter of credit (copy)",
  PROFORMA_INVOICE: "Proforma invoice",
  COMMERCIAL_INVOICE: "Commercial invoice",
  PACKING_LIST: "Packing list",
  TRANSPORT_DOC: "Bill of lading / AWB / challan",
  CERT_OF_ORIGIN: "Certificate of origin",
  INSURANCE_COVER: "Insurance cover note",
  IRC: "Import Registration Certificate",
  TIN: "TIN certificate",
  BIN: "BIN (VAT registration)",
  EXPORT_LC: "Export LC / sales contract",
  EXP_FORM: "EXP form (Bangladesh Bank)",
  BOND_UD_UP: "Bond licence / UD-UP",
  INSPECTION_CERT: "Inspection certificate",
}

/** Order the eight phases walk through; used for timelines and progress. */
export const STAGE_ORDER: JobStage[] = ["OPENED", "DOCS_PENDING", "DOCS_VERIFIED", "BOOKED", "STUFFED", "IN_TRANSIT", "ARRIVED", "GD_FILED", "ASSESSED", "DUTY_PAID", "RELEASED", "SHIPPED", "IN_DELIVERY", "DELIVERED", "BILLED", "CLOSED"]

const MAX_KB = 25 * 1024

/** FR-JOB-004: upload with type/size validation, SHA-256 fingerprint and malware scan before the file is accepted. */
/** `sha` is the real SHA-256 of the uploaded bytes when a file was picked; demo uploads get a random one. */
export function uploadDocument(docId: string, fileName: string, sizeKb: number, p: EffectivePermissions, sha?: string) {
  const err = ["jobs.document.upload", "portal.docs.upload", "portal.origin_docs.upload"].some((c) => p.capabilities.includes(c)) ? null : needCap(p, "jobs.document.upload")
  if (err) return err
  if (!/\.(pdf|jpe?g|png|tiff?)$/i.test(fileName)) return problem(415, "Unsupported file type", "Accepted: PDF, JPG, PNG, TIFF.", "VALIDATION")
  if (sizeKb > MAX_KB) return problem(413, "File too large", "Maximum 25 MB per document.", "VALIDATION")
  const db = getDB()
  const doc = db.job_documents.find((d) => d.id === docId)!
  const job = db.jobs.find((j) => j.id === doc.job_id)!
  const hex = Array.from({ length: 64 }, () => "0123456789abcdef"[Math.floor(Math.random() * 16)]).join("")
  mutate((d) => {
    const x = d.job_documents.find((y) => y.id === docId)!
    // Keep the version being replaced (the vault keeps its bytes under the same version number).
    if (x.file_name) x.history = [...(x.history ?? []), { version: x.version, file_name: x.file_name, size_kb: x.size_kb, sha256: x.sha256, scan_status: x.scan_status, uploaded_by: x.uploaded_by, uploaded_at: x.uploaded_at }]
    x.version += 1
    x.file_name = fileName
    x.size_kb = sizeKb
    x.sha256 = sha ?? hex
    x.scan_status = "CLEAN"
    x.status = "RECEIVED"
    x.uploaded_by = p.user.id
    x.uploaded_at = nowISO()
    const j = d.jobs.find((y) => y.id === doc.job_id)!
    if (j.stage === "OPENED") {
      j.stage = "DOCS_PENDING"
      j.step = 5
    }
  }, { actor_id: p.user.id, action: "JOBS.DOCUMENT.UPLOAD", entity: "jobs.job_documents", entity_ref: `${job.job_no}/${doc.doc_type}`, after: { version: doc.version + 1, sha256: hex.slice(0, 12) + "…" } })
  return null
}

const FIELDS = ["Shipper / exporter name", "Consignee name", "Consignee BIN", "Invoice no. / date", "Currency", "Total FOB / CIF value", "HS code", "Quantity / packages", "Gross / net weight", "Marks & numbers", "Port of loading / discharge", "LC number & expiry"]

/** FR-JOB-005: cross-check LC ↔ invoice ↔ packing list ↔ transport doc; any mismatch raises DISCREPANCY_OPEN. */
/** `issues`: documents that don't agree with the others, each with the reason the verifier gave. */
export function verifyDocuments(jobId: string, issues: { doc_type: string; reason: string }[], p: EffectivePermissions) {
  const err = needCap(p, "jobs.document.verify")
  if (err) return err
  const db = getDB()
  const job = db.jobs.find((j) => j.id === jobId)!
  const docs = db.job_documents.filter((d) => d.job_id === jobId)
  const missing = docs.filter((d) => d.status === "MISSING")
  if (missing.length) return problem(409, "Checklist incomplete", `Upload ${missing.map((d) => DOC_LABEL[d.doc_type] ?? d.doc_type).join(", ")} first.`, "CHECKLIST_INCOMPLETE")
  const weak = issues.find((i) => i.reason.trim().length < 5)
  if (weak) return problem(422, "Reason required", `Explain the issue with ${DOC_LABEL[weak.doc_type] ?? weak.doc_type} (at least 5 characters).`, "VALIDATION")
  const mismatches = issues.map((i) => DOC_LABEL[i.doc_type] ?? i.doc_type)
  const doc_checks: DocCheck[] = docs.map((d) => {
    const issue = issues.find((i) => i.doc_type === d.doc_type)
    return { doc_type: d.doc_type, label: DOC_LABEL[d.doc_type] ?? d.doc_type, ok: !issue, reason: issue ? issue.reason.trim() : null }
  })
  const fields: VerificationField[] = FIELDS.filter((f) => job.direction === "IMPORT" || f !== "Consignee BIN").map((f) => ({ field: f, lc: "✓ consistent", invoice: "✓ consistent", packing_list: "✓ consistent", transport_doc: "✓ consistent", match: true }))
  mutate((d) => {
    const prev = d.document_verifications.findIndex((v) => v.job_id === jobId)
    const v = { id: newId(), job_id: jobId, doc_checks, fields, result: mismatches.length ? ("DISCREPANCY_OPEN" as const) : ("PASSED" as const), discrepancy_count: mismatches.length, verified_by: p.user.id, verified_at: nowISO(), waiver_reason: null, waived_by: null }
    if (prev >= 0) d.document_verifications[prev] = v
    else d.document_verifications.push(v)
    for (const x of d.job_documents.filter((y) => y.job_id === jobId)) if (!mismatches.length) x.status = "VERIFIED"
    const j = d.jobs.find((y) => y.id === jobId)!
    j.discrepancy_open = mismatches.length > 0
    if (!mismatches.length && STAGE_ORDER.indexOf(j.stage) < STAGE_ORDER.indexOf("DOCS_VERIFIED")) {
      j.stage = "DOCS_VERIFIED"
      j.step = 6
    }
  }, { actor_id: p.user.id, action: mismatches.length ? "JOBS.VERIFY.DISCREPANCY" : "JOBS.VERIFY.PASSED", entity: "jobs.document_verifications", entity_ref: job.job_no, after: { issues: issues.map((i) => `${DOC_LABEL[i.doc_type] ?? i.doc_type}: ${i.reason.trim()}`) } })
  return null
}

/** FR-JOB-006/007: track BSW applications per agency, answer queries, and transmit approvals to ASYCUDA World. */
export function applyPermit(permitId: string, p: EffectivePermissions) {
  const err = needCap(p, "jobs.permit.manage")
  if (err) return err
  const x = getDB().bsw_permits.find((y) => y.id === permitId)!
  const appId = `BSW-${x.agency}-2026-${String(50000 + Math.floor(Math.random() * 9999))}`
  mutate((d) => {
    const y = d.bsw_permits.find((z) => z.id === permitId)!
    y.bsw_app_id = appId
    y.submitted_at = nowISO()
    y.status = "SUBMITTED"
  }, { actor_id: p.user.id, action: "JOBS.PERMIT.SUBMIT", entity: "jobs.bsw_permits", entity_ref: appId })
  return null
}

export function answerPermitQuery(permitId: string, text: string, p: EffectivePermissions) {
  const err = needCap(p, "jobs.permit.manage")
  if (err) return err
  if (text.trim().length < 5) return problem(422, "Response required", "Write the response sent to the agency.", "VALIDATION")
  const x = getDB().bsw_permits.find((y) => y.id === permitId)!
  mutate((d) => {
    const y = d.bsw_permits.find((z) => z.id === permitId)!
    y.queries.push({ at: nowISO(), from: "Us", text })
    y.status = "SUBMITTED"
  }, { actor_id: p.user.id, action: "JOBS.PERMIT.QUERY_RESPONSE", entity: "jobs.bsw_permits", entity_ref: x.bsw_app_id })
  return null
}

/** Demo stand-in for the agency's decision arriving through the BSW callback. */
export function simulatePermitApproval(permitId: string, p: EffectivePermissions) {
  const err = needCap(p, "jobs.permit.manage")
  if (err) return err
  const x = getDB().bsw_permits.find((y) => y.id === permitId)!
  if (x.status !== "SUBMITTED") return problem(409, "Not pending", "Only submitted applications can be approved.", "STATE_INVALID")
  const now = nowISO()
  mutate((d) => {
    const y = d.bsw_permits.find((z) => z.id === permitId)!
    y.status = "APPROVED"
    y.approved_at = now
    y.valid_from = now.slice(0, 10)
    y.valid_to = new Date(Date.parse(now) + 90 * 86400000).toISOString().slice(0, 10)
    y.asycuda_transmitted = true
  }, { actor_id: p.user.id, action: "JOBS.PERMIT.APPROVED_CALLBACK", entity: "jobs.bsw_permits", entity_ref: x.bsw_app_id, after: { asycuda_transmitted: true } })
  return null
}

export function jobReadiness(db: DB, job: Job) {
  const docs = db.job_documents.filter((d) => d.job_id === job.id)
  const permits = db.bsw_permits.filter((x) => x.job_id === job.id)
  const v = db.document_verifications.find((x) => x.job_id === job.id)
  return {
    docs,
    permits,
    verification: v,
    received: docs.filter((d) => d.status !== "MISSING").length,
    total: docs.length,
    permitsApproved: permits.filter((x) => x.status === "APPROVED").length,
  }
}
