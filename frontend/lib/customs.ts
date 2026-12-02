"use client"

/* Module 4 actions: GD lodgement, assessment, release (DO + gate pass) and
 * the GD deadline / RTGS window rules (FR-CUS-001…010). */
import { getDB, mutate, newId, nowISO } from "./store"
import { reference } from "./seed"
import type { EffectivePermissions } from "./rbac"
import type { Declaration, Job } from "./types"
import { computeDuty, resolveRates, tariffOn } from "./duty"
import { canFileGD, type Problem } from "./workflow"
import { workingDaysSince } from "./alerts"

const problem = (status: number, title: string, detail: string, code: string): Problem => ({ status, title, detail, code })
const needCap = (p: EffectivePermissions, cap: string) => (p.capabilities.includes(cap) ? null : problem(403, "Forbidden", `Missing capability ${cap}.`, "RBAC_CAPABILITY_MISSING"))

/** Customs Act 2023 s.82: GD within 5 working days of unloading (Friday weekend). */
export function gdDeadlineState(gd: Pick<Declaration, "unloaded_at" | "lodged_at" | "status">, now: Date) {
  if (!gd.unloaded_at) return { day: 0, state: "NOT_STARTED" as const }
  const day = workingDaysSince(gd.unloaded_at, now)
  if (gd.status !== "DRAFT") return { day, state: "FILED" as const }
  return { day, state: day >= 5 ? ("OVERDUE" as const) : day >= 3 ? ("DUE" as const) : ("OPEN" as const) }
}

/** BEFTN/RTGS cut-off for same-day duty settlement (opens 10:00, alert from 14:30 BST, closes 16:00). */
export function rtgsWindow(now: Date) {
  const bst = new Date(now.getTime() + 6 * 3_600_000)
  const mins = bst.getUTCHours() * 60 + bst.getUTCMinutes()
  const weekend = bst.getUTCDay() === 5 || bst.getUTCDay() === 6
  if (weekend) return { open: false, closingSoon: false, label: "Closed (weekend)" }
  if (mins < 10 * 60) return { open: false, closingSoon: false, label: "Opens 10:00 BST" }
  if (mins >= 16 * 60) return { open: false, closingSoon: false, label: "Closed for today (16:00 BST)" }
  return { open: true, closingSoon: mins >= 14 * 60 + 30, label: "open until 16:00 BST" }
}

const LANES: Declaration["lane"][] = ["GREEN", "YELLOW", "YELLOW", "RED", "BLUE"]

/** FR-CUS-002: lodge the GD in ASYCUDA World (blocked by DISCREPANCY_OPEN or pending permits). */
export function lodgeGD(jobId: string, p: EffectivePermissions) {
  const err = needCap(p, "customs.gd.file")
  if (err) return err
  const db = getDB()
  const job = db.jobs.find((j) => j.id === jobId)!
  const block = job.direction === "IMPORT" ? canFileGD(db, job) : null
  if (block) return problem(409, "GD filing blocked", block, job.discrepancy_open ? "DISCREPANCY_OPEN" : "PERMITS_PENDING")
  if (db.declarations.some((d) => d.job_id === jobId)) return problem(409, "Already lodged", "This job already has a Goods Declaration.", "IDEMPOTENCY_CONFLICT")
  const port = reference.ports.find((x) => x.code === job.port_code)
  const fx = db.fx_rates.find((f) => f.currency === "USD" && f.type === "CUSTOMS")?.rate_bdt ?? 122
  const container = db.containers.find((c) => c.job_id === jobId)
  const cnum = `C-${String(50000 + Math.floor(Math.random() * 9999)).padStart(6, "0")}`
  const now = nowISO()
  const gd: Declaration = {
    id: newId(),
    job_id: jobId,
    gd_type: job.direction === "IMPORT" ? (job.bonded ? "IM7" : "IM4") : "EX1",
    customs_office_code: port?.customs_office_code ?? "301",
    customs_office: port?.customs_office ?? "Custom House",
    declarant_code: "AIN-301-0457",
    reg_year: 2026,
    c_number: cnum,
    cpc: job.bonded ? "7100" : "4000",
    lane: LANES[Math.floor(Math.random() * LANES.length)],
    status: "LODGED",
    unloaded_at: container?.landed_at ?? job.landed_at,
    filing_deadline: null,
    lodged_at: now,
    assessed_at: null,
    ooc_at: null,
    items: [{ line: 1, hs_code: job.hs_code, description: job.commodity, packages: job.packages, gross_kg: job.gross_weight_kg, value_usd: job.cargo_value_usd }],
    cif: { fob_usd: job.cargo_value_usd, freight_usd: job.freight_usd, insurance_usd: job.insurance_usd, insurance_notional: !job.insurance_usd, fx },
    duty: null,
    importer_class: job.importer_class,
    queries: [],
    provisional: false,
    provisional_due: null,
    advance_ruling_ref: null,
    bsw_clp_codes: db.bsw_permits.filter((x) => x.job_id === jobId).map((x) => x.bsw_app_id),
    delivery_order: null,
    asycuda_ack: "PROCESSED",
  }
  mutate((d) => {
    d.declarations.push(gd)
    const j = d.jobs.find((x) => x.id === jobId)!
    j.stage = "GD_FILED"
    j.step = 12
  }, { actor_id: p.user.id, action: "CUSTOMS.GD.LODGE", entity: "customs.declarations", entity_ref: cnum, after: { lane: gd.lane } })
  return null
}

/** Demo stand-in for the ASYCUDA assessment notice: computes duty with the 6-layer engine. */
export function recordAssessment(gdId: string, p: EffectivePermissions) {
  const err = needCap(p, "customs.gd.file")
  if (err) return err
  const db = getDB()
  const gd = db.declarations.find((x) => x.id === gdId)!
  if (gd.status !== "LODGED") return problem(409, "Not lodged", "Only lodged declarations can be assessed.", "STATE_INVALID")
  const job = db.jobs.find((j) => j.id === gd.job_id)!
  const day = nowISO().slice(0, 10)
  const t = tariffOn(db.hs_tariffs, job.hs_code, day)
  if (!t) return problem(422, "No tariff line", `HS ${job.hs_code} has no effective tariff.`, "VALIDATION")
  const rates = resolveRates(t, db.at_rates, gd.importer_class, day)
  const r = computeDuty({ fob: gd.cif.fob_usd, freight: gd.cif.freight_usd, insurance: gd.cif.insurance_notional ? null : gd.cif.insurance_usd, fx: gd.cif.fx, rates })
  mutate((d) => {
    const x = d.declarations.find((y) => y.id === gdId)!
    x.status = "ASSESSED"
    x.assessed_at = nowISO()
    x.duty = { cif_bdt: r.cif_bdt, av_bdt: r.av_bdt, cd: r.cd, rd: r.rd, sd: r.sd, vat: r.vat, at: r.at, ait: r.ait, total: r.total, tti_pct: r.tti_pct }
    const j = d.jobs.find((y) => y.id === x.job_id)!
    j.stage = "ASSESSED"
    j.step = 13
  }, { actor_id: p.user.id, action: "CUSTOMS.GD.ASSESSED", entity: "customs.declarations", entity_ref: gd.c_number, after: { total: r.total } })
  return null
}

/** FR-CUS-007/008: after duty is paid, record OOC, the carrier DO and the port gate pass. */
export function releaseCargo(gdId: string, p: EffectivePermissions) {
  const err = needCap(p, "customs.gate_pass.manage")
  if (err) return err
  const db = getDB()
  const gd = db.declarations.find((x) => x.id === gdId)!
  if (gd.status !== "PAID") return problem(409, "Duty not paid", "Release requires the duty payment to be settled (Step 14).", "STATE_INVALID")
  const job = db.jobs.find((j) => j.id === gd.job_id)!
  const containers = db.containers.filter((c) => c.job_id === job.id)
  const now = nowISO()
  const n = db.gate_passes.length + 1
  const portShort = job.port_code.slice(2, 5)
  mutate((d) => {
    const x = d.declarations.find((y) => y.id === gdId)!
    x.status = "RELEASED"
    x.ooc_at = now
    x.delivery_order = x.delivery_order ?? { do_no: `DO-${portShort}-2026-${String(4000 + n)}`, issued_at: now, valid_until: new Date(Date.parse(now) + 3 * 86400000).toISOString(), charges_bdt: 13800 }
    d.gate_passes.push({ id: newId(), gp_no: `GP-${portShort}-2026-${String(n).padStart(4, "0")}`, job_id: job.id, port_code: job.port_code, container_nos: containers.map((c) => c.container_no), issued_at: now, gate_out_at: null, port_bill_bdt: 16500 * Math.max(1, containers.length), equipment: "Reach stacker + prime mover", status: "ISSUED", captured_offline: false })
    const j = d.jobs.find((y) => y.id === job.id)!
    j.stage = "RELEASED"
    j.step = 16
  }, { actor_id: p.user.id, action: "CUSTOMS.RELEASE", entity: "customs.gate_passes", entity_ref: job.job_no })
  return null
}

export function jobCustoms(job: Job) {
  const db = getDB()
  return { gd: db.declarations.find((d) => d.job_id === job.id), payments: db.duty_payments.filter((x) => x.job_id === job.id), passes: db.gate_passes.filter((g) => g.job_id === job.id) }
}

/** FR-CUS-008: gate-out stops the port storage clock. Also called from the field app's offline queue. */
export function recordGateOut(gpId: string, p: EffectivePermissions, opts: { offline?: boolean; clientId?: string } = {}) {
  if (!p.capabilities.includes("customs.gate_pass.manage") && !p.capabilities.includes("field.port_gate")) return problem(403, "Forbidden", "Missing customs.gate_pass.manage.", "RBAC_CAPABILITY_MISSING")
  const db = getDB()
  if (opts.clientId && db.audit_events.some((e) => e.correlation_id === opts.clientId)) return null
  const gp = db.gate_passes.find((x) => x.id === gpId)!
  if (gp.status !== "ISSUED") return problem(409, "Already gated out", `${gp.gp_no} was used at ${gp.gate_out_at}.`, "IDEMPOTENCY_CONFLICT")
  mutate((d) => {
    const g = d.gate_passes.find((x) => x.id === gpId)!
    g.status = "USED"
    g.gate_out_at = nowISO()
    g.captured_offline = !!opts.offline
    for (const c of d.containers.filter((x) => gp.container_nos.includes(x.container_no))) {
      c.gate_out_at = g.gate_out_at
      c.status = "GATED_OUT"
    }
  }, { actor_id: p.user.id, action: "CUSTOMS.GATE_OUT", entity: "customs.gate_passes", entity_ref: gp.gp_no, after: { offline: !!opts.offline }, correlation_id: opts.clientId })
  return null
}
