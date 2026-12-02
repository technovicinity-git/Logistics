/* Executive KPI engine (SRS §4.8, FR-MIS-001) — the seven formulas exactly as
 * specified, plus the supporting aggregates for the MIS dashboards. */
import type { DB } from "./seed"
import { DEMO_NOW } from "./clock"
import type { Invoice, Job, JobStage } from "./types"

const DAY = 86_400_000
const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0)

export const phaseOf = (step: number) => (step <= 3 ? 1 : step <= 6 ? 2 : step <= 10 ? 3 : step <= 16 ? 4 : step <= 22 ? 5 : step <= 25 ? 6 : step <= 30 ? 7 : 8)

/** Job pipeline phase (Phase 6 is conditional and runs alongside Phase 5). */
export const STAGE_PHASE: Record<JobStage, number> = {
  OPENED: 2, DOCS_PENDING: 2, DOCS_VERIFIED: 2, BOOKED: 3, STUFFED: 3, IN_TRANSIT: 3, ARRIVED: 3, GD_FILED: 4, ASSESSED: 4, DUTY_PAID: 4, RELEASED: 4, SHIPPED: 4, IN_DELIVERY: 5, DELIVERED: 5, BILLED: 7, CLOSED: 7,
}

export const outstanding = (i: Invoice) => (i.status === "FINALIZED" ? Math.max(0, i.totals.grand + (i.adjust_bdt ?? 0) - i.paid_bdt) : 0)

export function ageingBucket(i: Invoice, now = DEMO_NOW) {
  const due = i.due_date ? new Date(i.due_date).getTime() : now.getTime()
  const age = Math.floor((now.getTime() - (i.issued_at ? new Date(i.issued_at).getTime() : due)) / DAY)
  return age <= 30 ? "0–30" : age <= 60 ? "31–60" : age <= 90 ? "61–90" : age <= 180 ? "91–180" : "180+"
}
export const BUCKETS = ["0–30", "31–60", "61–90", "91–180", "180+"] as const

/** Taxable (non-reimbursable) margin of a job: estimate from the frozen cost sheet, actual from invoice + actual costs. */
export function jobMargin(db: DB, job: Job) {
  const cs = db.cost_sheets.find((c) => c.id === job.cost_sheet_id)
  const est = cs?.margin_bdt ?? 0
  const estPct = cs?.margin_pct ?? 0
  const inv = db.invoices.find((i) => i.job_id === job.id && i.section_b.length)
  const jc = db.job_costs.find((c) => c.job_id === job.id)
  if (!inv || !jc) return { est, estPct, actual: null as number | null, actualPct: null as number | null }
  const serviceRevenue = inv.totals.service
  const serviceCost = sum(jc.lines.filter((l) => !["CUSTOMS_DUTY", "PORT_TERMINAL"].includes(l.category)).map((l) => l.actual_bdt))
  const actual = Math.round((serviceRevenue - serviceCost) * 100) / 100
  return { est, estPct, actual, actualPct: serviceRevenue ? (actual / serviceRevenue) * 100 : null }
}

export function computeKpis(db: DB, jobs: Job[], now = DEMO_NOW) {
  const ids = new Set(jobs.map((j) => j.id))
  // 1. Quotation conversion rate
  const sent = db.quotations.filter((q) => ["SENT", "NEGOTIATION", "WON", "LOST", "EXPIRED"].includes(q.status))
  const won = sent.filter((q) => q.status === "WON")
  // 2. Document accuracy
  const ver = db.document_verifications.filter((v) => ids.has(v.job_id))
  const clean = ver.filter((v) => v.discrepancy_count === 0)
  // 3. Clearance turnaround
  const cleared = db.declarations.filter((d) => ids.has(d.job_id) && d.ooc_at && d.unloaded_at)
  const tat = cleared.map((d) => (new Date(d.ooc_at!).getTime() - new Date(d.unloaded_at!).getTime()) / DAY)
  // 4. Demurrage & detention ratio
  const dd = sum(db.job_costs.filter((c) => ids.has(c.job_id)).flatMap((c) => c.lines.filter((l) => l.category === "DEMURRAGE_DETENTION").map((l) => l.actual_bdt)))
  const value = sum(jobs.map((j) => db.invoices.find((i) => i.job_id === j.id)?.totals.grand ?? j.cargo_value_usd * 122))
  // 5. On-time delivery
  const pods = db.pods.filter((p) => ids.has(p.job_id))
  const onTime = pods.filter((p) => p.on_time)
  // 6. Job margin variance (billed / closed jobs)
  const margins = jobs.filter((j) => ["BILLED", "CLOSED"].includes(j.stage)).map((j) => jobMargin(db, j)).filter((m) => m.actual != null)
  const estM = sum(margins.map((m) => m.est))
  const actM = sum(margins.map((m) => m.actual!))
  // 7. Receivable days (DSO), 90-day window
  const periodDays = 90
  const inv = db.invoices.filter((i) => ids.has(i.job_id) && i.status === "FINALIZED")
  const ending = sum(inv.map(outstanding))
  const creditSales = sum(inv.filter((i) => i.issued_at && now.getTime() - new Date(i.issued_at).getTime() <= periodDays * DAY).map((i) => i.totals.grand))

  return {
    conversion: { value: sent.length ? (won.length / sent.length) * 100 : null, won: won.length, sent: sent.length },
    docAccuracy: { value: ver.length ? (clean.length / ver.length) * 100 : null, clean: clean.length, total: ver.length },
    clearance: { value: tat.length ? sum(tat) / tat.length : null, n: tat.length },
    ddRatio: { value: value ? (dd / value) * 100 : null, dd, base: value },
    otd: { value: pods.length ? (onTime.length / pods.length) * 100 : null, onTime: onTime.length, total: pods.length },
    margin: { est: estM, actual: actM, variance: actM - estM, variancePct: estM ? ((actM - estM) / estM) * 100 : null, n: margins.length },
    dso: { value: creditSales ? (ending / creditSales) * periodDays : null, ending, creditSales, periodDays },
  }
}
export type Kpis = ReturnType<typeof computeKpis>
