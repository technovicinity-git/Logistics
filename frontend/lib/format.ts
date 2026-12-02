import { DEMO_NOW } from "./clock"

/** SRS §6.2: BDT shown with Lakh/Crore grouping (en-IN) or international grouping. */
export type NumberMode = "lakh" | "intl"

const TZ = "Asia/Dhaka"
const HOUR = 3_600_000
const DAY = 24 * HOUR

export function money(n: number | null | undefined, mode: NumberMode = "lakh", opts: { decimals?: number; symbol?: boolean } = {}) {
  if (n == null || Number.isNaN(n)) return "—"
  const { decimals = 2, symbol = true } = opts
  const s = new Intl.NumberFormat(mode === "lakh" ? "en-IN" : "en-US", { minimumFractionDigits: decimals, maximumFractionDigits: decimals }).format(Math.abs(n))
  const sign = n < 0 && Number(s.replace(/,/g, "")) !== 0 ? "−" : ""
  return symbol ? `${sign}৳${s}` : `${sign}${s}`
}

/** Short form for tiles: ৳12.67 L / ৳1.27 Cr (lakh mode) or ৳1.27M (intl). */
export function moneyShort(n: number | null | undefined, mode: NumberMode = "lakh") {
  if (n == null || Number.isNaN(n)) return "—"
  const a = Math.abs(n)
  const sign = n < 0 ? "−" : ""
  if (mode === "lakh") {
    if (a >= 1e7) return `${sign}৳${(a / 1e7).toFixed(2)} Cr`
    if (a >= 1e5) return `${sign}৳${(a / 1e5).toFixed(2)} L`
    return `${sign}৳${new Intl.NumberFormat("en-IN", { maximumFractionDigits: 0 }).format(a)}`
  }
  return `${sign}৳${new Intl.NumberFormat("en-US", { notation: "compact", maximumFractionDigits: 2 }).format(a)}`
}

export function num(n: number | null | undefined, decimals = 0, mode: NumberMode = "lakh") {
  if (n == null || Number.isNaN(n)) return "—"
  return new Intl.NumberFormat(mode === "lakh" ? "en-IN" : "en-US", { minimumFractionDigits: decimals, maximumFractionDigits: decimals }).format(n)
}

export function usd(n: number | null | undefined, decimals = 2) {
  if (n == null) return "—"
  return `US$${new Intl.NumberFormat("en-US", { minimumFractionDigits: decimals, maximumFractionDigits: decimals }).format(n)}`
}

export const pct = (n: number | null | undefined, decimals = 1) => (n == null || !Number.isFinite(n) ? "—" : `${n.toFixed(decimals)}%`)

const dFmt = new Intl.DateTimeFormat("en-GB", { timeZone: TZ, day: "2-digit", month: "short", year: "numeric" })
const dtFmt = new Intl.DateTimeFormat("en-GB", { timeZone: TZ, day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", hour12: false })
const tFmt = new Intl.DateTimeFormat("en-GB", { timeZone: TZ, hour: "2-digit", minute: "2-digit", hour12: false })
const dShort = new Intl.DateTimeFormat("en-GB", { timeZone: TZ, day: "2-digit", month: "short" })

/** All timestamps are stored in UTC and displayed in Asia/Dhaka (BST, UTC+6). */
export const fmtDate = (iso: string | null | undefined) => (iso ? dFmt.format(new Date(iso)) : "—")
export const fmtDateTime = (iso: string | null | undefined) => (iso ? `${dtFmt.format(new Date(iso))}` : "—")
export const fmtTime = (iso: string | null | undefined) => (iso ? tFmt.format(new Date(iso)) : "—")
export const fmtDayMonth = (iso: string | null | undefined) => (iso ? dShort.format(new Date(iso)) : "—")

export function hoursUntil(iso: string | null | undefined, now = DEMO_NOW) {
  if (!iso) return null
  return (new Date(iso).getTime() - now.getTime()) / HOUR
}
export function daysUntil(iso: string | null | undefined, now = DEMO_NOW) {
  if (!iso) return null
  return (new Date(iso).getTime() - now.getTime()) / DAY
}

/** "in 3d 4h" / "5h ago" relative to the demo clock. */
export function relative(iso: string | null | undefined, now = DEMO_NOW) {
  if (!iso) return "—"
  const diff = new Date(iso).getTime() - now.getTime()
  const a = Math.abs(diff)
  let s: string
  if (a < HOUR) s = `${Math.max(1, Math.round(a / 60000))}m`
  else if (a < DAY) s = `${Math.round(a / HOUR)}h`
  else {
    const d = Math.floor(a / DAY)
    const h = Math.round((a - d * DAY) / HOUR)
    s = d >= 7 || h === 0 ? `${d}d` : `${d}d ${h}h`
  }
  return diff >= 0 ? `in ${s}` : `${s} ago`
}

/** SNAKE_CASE enum → "Snake case" */
const ACRONYMS = /\b(eou|bsw|gd|do|pod|grn|rtgs|vat|ait|cnf|bin|tin|kyc|fefo|fx|igm|awb|bl|lc|ftl|ptl|teu|feu|eir|ooc|iso|sbw|gbw|cbm|cfs|icd|ud|oems|vds|tds|iata|irc|erc|capa|csat|nps|brta|cpa|ff|cn|dn|mr|mfa|pdpa|ftz|sro|otp)\b/g
export function labelize(v: string | null | undefined) {
  if (!v) return "—"
  const s = v
    .replace(/_/g, " ")
    .toLowerCase()
    .replace(/\bud up\b/g, "UD/UP")
    .replace(/\bmushak (\d) (\d)\b/g, "mushak $1.$2")
    .replace(/\birc erc\b/g, "IRC/ERC")
    .replace(/\bbin tin\b/g, "BIN/TIN")
    .replace(ACRONYMS, (m) => (m === "cnf" ? "C&F" : m.toUpperCase()))
  return s.charAt(0).toUpperCase() + s.slice(1)
}

export const MODE_LABEL: Record<string, string> = { SEA_FCL: "Sea FCL", SEA_LCL: "Sea LCL", AIR: "Air", LAND: "Land", MULTIMODAL: "Multimodal" }

export function initials(name: string) {
  return name.split(/\s+/).filter(Boolean).slice(0, 2).map((p) => p[0]).join("").toUpperCase()
}
