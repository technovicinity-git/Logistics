/* Dual-Clock Free-Time, Demurrage and Detention engine (FR-CUS-010/011).
 *
 * Clock A — port/terminal storage rent: starts at common landing, stops at
 *           gate-out. Slabs, penal multiplier and waiver overlays come from
 *           the effective-dated port tariff.
 * Clock B — shipping-line container detention: starts at discharge, stops at
 *           empty return (EIR). Free time = negotiated B/L days, else the
 *           carrier default (dry / reefer).
 *
 * The two clocks are legally independent: a waiver on one never reduces the
 * other. All amounts are forecasts for the demo clock. */
import type { Container, LineDetention, PortSlab, PortTariff } from "./types"
import { DEMO_NOW } from "./clock"

const HOUR = 3_600_000
const DAY = 24 * HOUR

export type AlertLevel = "NONE" | "T48" | "T24" | "EXPIRED"
export interface ClockResult {
  clock: "PORT" | "LINE"
  state: "NOT_STARTED" | "IN_FREE_TIME" | "CHARGING" | "STOPPED"
  started_at: string | null
  stopped_at: string | null
  free_days: number
  free_until: string | null
  days_elapsed: number
  chargeable_days: number
  hours_to_expiry: number | null
  accrued_usd: number
  next_day_usd: number
  alert: AlertLevel
  note: string | null
}

const rateFor = (slab: PortSlab | undefined, type: string) => (slab ? (type.startsWith("20") ? slab.usd_20 ?? 0 : slab.usd_40 ?? 0) : 0)
const slabFor = (slabs: PortSlab[], chargeDay: number) => slabs.find((s) => chargeDay >= s.from_day && (s.to_day == null || chargeDay <= s.to_day))

function run(
  clock: "PORT" | "LINE",
  start: string | null,
  stop: string | null,
  freeDays: number,
  dayRate: (chargeDay: number, calendarDay: number, onDate: Date) => number,
  now: Date,
  note: string | null,
): ClockResult {
  if (!start) {
    return { clock, state: "NOT_STARTED", started_at: null, stopped_at: null, free_days: freeDays, free_until: null, days_elapsed: 0, chargeable_days: 0, hours_to_expiry: null, accrued_usd: 0, next_day_usd: 0, alert: "NONE", note }
  }
  const s = new Date(start).getTime()
  const freeUntil = s + freeDays * DAY
  const end = stop ? new Date(stop).getTime() : now.getTime()
  const elapsed = Math.max(0, Math.ceil((end - s) / DAY))
  const chargeable = Math.max(0, elapsed - freeDays)
  let accrued = 0
  for (let d = 1; d <= chargeable; d++) accrued += dayRate(d, freeDays + d, new Date(s + (freeDays + d - 1) * DAY))
  const hoursToExpiry = stop ? null : (freeUntil - now.getTime()) / HOUR
  const alert: AlertLevel = stop ? "NONE" : hoursToExpiry! <= 0 ? "EXPIRED" : hoursToExpiry! <= 24 ? "T24" : hoursToExpiry! <= 48 ? "T48" : "NONE"
  return {
    clock,
    state: stop ? "STOPPED" : chargeable > 0 ? "CHARGING" : "IN_FREE_TIME",
    started_at: start,
    stopped_at: stop,
    free_days: freeDays,
    free_until: new Date(freeUntil).toISOString(),
    days_elapsed: elapsed,
    chargeable_days: chargeable,
    hours_to_expiry: hoursToExpiry,
    accrued_usd: Math.round(accrued * 100) / 100,
    next_day_usd: stop ? 0 : dayRate(chargeable + 1, elapsed + 1, new Date(end + DAY)),
    alert,
    note,
  }
}

export function portClock(c: Container, tariff: PortTariff | undefined, now = DEMO_NOW): ClockResult {
  if (!tariff) return run("PORT", null, null, 0, () => 0, now, "No effective port tariff")
  const activeWaiver = (d: Date) => tariff.waivers.find((w) => w.from <= d.toISOString().slice(0, 10) && d.toISOString().slice(0, 10) <= w.to)
  const waiverNow = activeWaiver(now)
  return run(
    "PORT",
    c.landed_at,
    c.gate_out_at,
    tariff.free_days,
    (chargeDay, calDay, onDate) => {
      const base = rateFor(slabFor(tariff.slabs, chargeDay), c.type)
      const penal = tariff.penal_after_day != null && calDay > tariff.penal_after_day && !activeWaiver(onDate) ? tariff.penal_multiplier : 1
      return base * penal
    },
    now,
    waiverNow ? `${waiverNow.ref}: ${waiverNow.effect}` : null,
  )
}

export function lineClock(c: Container, sched: LineDetention | undefined, now = DEMO_NOW): ClockResult {
  const reefer = c.type.includes("RF")
  const free = c.negotiated_free_days ?? (sched ? (reefer ? sched.reefer_free_days : sched.dry_free_days) : c.line_free_days)
  const note = c.negotiated_free_days ? `Negotiated ${c.negotiated_free_days} days on B/L` : "Carrier default free time"
  return run(
    "LINE",
    c.landed_at,
    c.empty_returned_at,
    free,
    (chargeDay) => (sched ? rateFor(slabFor(sched.slabs, chargeDay), c.type) * (reefer ? sched.reefer_multiplier : 1) : 0),
    now,
    note,
  )
}

export const ALERT_RANK: Record<AlertLevel, number> = { NONE: 0, T48: 1, T24: 2, EXPIRED: 3 }
export const worst = (a: AlertLevel, b: AlertLevel) => (ALERT_RANK[a] >= ALERT_RANK[b] ? a : b)
