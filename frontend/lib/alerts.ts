/* Operational alert sweep — the client-side equivalent of the Celery Beat
 * jobs in SRS §2.2 (demurrage countdowns, GD deadlines, cutoffs, DO expiry,
 * RTGS window, licence/fleet renewals). */
import type { DB } from "./seed"
import { DEMO_NOW } from "./seed"
import { lineClock, portClock } from "./demurrage"
import type { Index } from "./lookups"

export type AlertSeverity = "critical" | "warning" | "info"
export interface OpsAlert {
  id: string
  severity: AlertSeverity
  category: "DEMURRAGE" | "DETENTION" | "GD_DEADLINE" | "CUTOFF" | "DO_EXPIRY" | "RTGS" | "DOCS" | "PERMIT" | "LICENCE" | "FLEET" | "TRIP" | "FINANCE"
  title: string
  detail: string
  href: string
  job_id?: string
  rule: string
}

const HOUR = 3_600_000
const hoursTo = (iso: string, now: Date) => (new Date(iso).getTime() - now.getTime()) / HOUR

/** Working days elapsed between two instants (Fri is the Bangladesh weekend; Sat working for ports). */
export function workingDaysSince(iso: string, now = DEMO_NOW) {
  let d = new Date(iso)
  let n = 0
  while (d < now) {
    d = new Date(d.getTime() + 24 * HOUR)
    if (d <= now && d.getUTCDay() !== 5) n++
  }
  return n
}

export function computeAlerts(db: DB, ix: Index, jobIds: Set<string>, now = DEMO_NOW): OpsAlert[] {
  const out: OpsAlert[] = []
  const jobNo = (id: string) => ix.job.get(id)?.job_no ?? "—"

  // FR-CUS-010/011 dual clocks
  for (const c of db.containers) {
    if (!jobIds.has(c.job_id) || !c.landed_at) continue
    const p = portClock(c, ix.portTariff.get(c.port_code), now)
    const l = lineClock(c, c.carrier_id ? ix.lineSchedule.get(c.carrier_id) : undefined, now)
    for (const [clk, cat] of [[p, "DEMURRAGE"], [l, "DETENTION"]] as const) {
      if (clk.alert === "NONE") continue
      const sev: AlertSeverity = clk.alert === "T48" ? "warning" : "critical"
      const label = cat === "DEMURRAGE" ? "Port storage free time" : "Line detention free time"
      out.push({
        id: `${cat}-${c.container_no}`,
        severity: sev,
        category: cat,
        title: clk.alert === "EXPIRED" ? `${label} expired — ${c.container_no}` : `${label} ends ${clk.alert === "T24" ? "within 24 h" : "within 48 h"} — ${c.container_no}`,
        detail: `${jobNo(c.job_id)} · ${clk.alert === "EXPIRED" ? `${clk.chargeable_days} chargeable day(s), next day ≈ US$${clk.next_day_usd}` : `free until ${new Date(clk.free_until!).toLocaleString("en-GB", { timeZone: "Asia/Dhaka", day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" })}`}`,
        href: "/customs/demurrage",
        job_id: c.job_id,
        rule: "FR-CUS-011",
      })
    }
  }

  // FR-CUS-004 — 5-working-day GD filing deadline, warnings on Day 3 and Day 4
  for (const j of db.jobs) {
    if (!jobIds.has(j.id) || j.direction !== "IMPORT" || !j.landed_at || j.stage !== "ARRIVED") continue
    const wd = workingDaysSince(j.landed_at, now)
    if (wd >= 3) {
      out.push({ id: `GD-${j.id}`, severity: wd >= 4 ? "critical" : "warning", category: "GD_DEADLINE", title: `Goods Declaration not filed — working day ${wd} of 5`, detail: `${j.job_no} · unloaded ${new Date(j.landed_at).toLocaleDateString("en-GB", { timeZone: "Asia/Dhaka", day: "2-digit", month: "short" })}`, href: `/jobs/${j.id}?tab=customs`, job_id: j.id, rule: "FR-CUS-004" })
    }
  }

  // FR-FRT-003 — export cutoff T-24h / T-6h
  for (const b of db.bookings) {
    if (!jobIds.has(b.job_id) || !b.cutoffs || b.status === "SAILED") continue
    const h = hoursTo(b.cutoffs.gate_in, now)
    if (h <= 24 && h > -6) out.push({ id: `CUT-${b.id}`, severity: h <= 6 ? "critical" : "warning", category: "CUTOFF", title: `Port gate-in cutoff in ${Math.max(0, Math.round(h))} h`, detail: `${jobNo(b.job_id)} · ${b.vessel ?? b.flight_no} ${b.voyage ?? ""}`, href: `/jobs/${b.job_id}?tab=freight`, job_id: b.job_id, rule: "FR-FRT-003" })
  }

  // FR-CUS-009 — DO expiry 24 h
  for (const d of db.declarations) {
    if (!jobIds.has(d.job_id) || !d.delivery_order) continue
    const j = ix.job.get(d.job_id)
    if (!j || ["DELIVERED", "BILLED", "CLOSED"].includes(j.stage)) continue
    const h = hoursTo(d.delivery_order.valid_until, now)
    if (h <= 24) out.push({ id: `DO-${d.id}`, severity: h <= 0 ? "critical" : "warning", category: "DO_EXPIRY", title: h <= 0 ? `Delivery Order expired — revalidate` : `Delivery Order expires in ${Math.round(h)} h`, detail: `${j.job_no} · ${d.delivery_order.do_no}`, href: `/jobs/${j.id}?tab=customs`, job_id: j.id, rule: "FR-CUS-009" })
  }

  // FR-CUS-007 / §2.5 — RTGS window 10:00–16:00 BST, alert from 14:30
  const pending = db.duty_payments.filter((p) => jobIds.has(p.job_id) && (p.status === "REQUESTED" || p.status === "APPROVED"))
  if (pending.length) {
    const bst = new Date(now.getTime() + 6 * HOUR)
    const mins = bst.getUTCHours() * 60 + bst.getUTCMinutes()
    const late = mins >= 14 * 60 + 30
    out.push({ id: "RTGS", severity: late ? "critical" : "warning", category: "RTGS", title: `${pending.length} duty payment(s) awaiting same-day RTGS settlement`, detail: late ? "RTGS window closes 16:00 BST — approve now" : "Sonali Bank RTGS window 10:00–16:00 BST", href: "/customs/duty-payments", rule: "FR-CUS-007" })
  }

  // FR-JOB-005 discrepancy & permits
  for (const v of db.document_verifications) if (jobIds.has(v.job_id) && v.result === "DISCREPANCY_OPEN") out.push({ id: `DISC-${v.id}`, severity: "critical", category: "DOCS", title: "Document discrepancy blocks GD filing", detail: `${jobNo(v.job_id)} · ${v.fields.filter((f) => !f.match).map((f) => f.field).join(", ")}`, href: `/jobs/${v.job_id}?tab=documents`, job_id: v.job_id, rule: "FR-JOB-005" })
  for (const p of db.bsw_permits) if (jobIds.has(p.job_id) && p.status === "QUERY") out.push({ id: `PERM-${p.id}`, severity: "warning", category: "PERMIT", title: `${p.agency} raised a query on BSW permit`, detail: `${jobNo(p.job_id)} · ${p.bsw_app_id}`, href: `/jobs/${p.job_id}?tab=documents`, job_id: p.job_id, rule: "FR-JOB-007" })

  // FR-MIS-004 licences, FR-MIS-002 fleet docs (30/15/7)
  const today = now.toISOString().slice(0, 10)
  const daysTo = (d: string) => Math.round((new Date(d).getTime() - new Date(today).getTime()) / (24 * HOUR))
  for (const l of db.company_licences) {
    if (!l.expiry_date) continue
    const d = daysTo(l.expiry_date)
    if (d <= 30) out.push({ id: `LIC-${l.id}`, severity: d < 0 ? "critical" : d <= 15 ? "warning" : "info", category: "LICENCE", title: d < 0 ? `${l.name} expired` : `${l.name} expires in ${d} days`, detail: l.number, href: "/compliance", rule: "FR-MIS-004" })
  }
  for (const v of db.vehicles) {
    for (const [k, label] of [["brta_fitness_expiry", "Fitness"], ["tax_token_expiry", "Tax token"], ["route_permit_expiry", "Route permit"], ["insurance_expiry", "Insurance"]] as const) {
      const d = daysTo(v[k])
      if (d <= 15) out.push({ id: `VEH-${v.id}-${k}`, severity: d < 0 ? "critical" : d <= 7 ? "warning" : "info", category: "FLEET", title: d < 0 ? `${label} expired — ${v.reg_no}` : `${label} expires in ${d} days — ${v.reg_no}`, detail: d < 0 ? "Vehicle blocked from dispatch (FR-TRN-002)" : "Renew before next dispatch", href: "/fleet", rule: "FR-MIS-002" })
    }
  }

  for (const t of db.trips) for (const a of t.alerts) if (t.status !== "DELIVERED") out.push({ id: `TRIP-${t.id}-${a.at}`, severity: "warning", category: "TRIP", title: `${t.trip_no}: ${a.text}`, detail: t.route, href: `/transport/trips`, rule: "FR-TRN-005" })

  const rank = { critical: 0, warning: 1, info: 2 }
  return out.sort((a, b) => rank[a.severity] - rank[b.severity])
}
