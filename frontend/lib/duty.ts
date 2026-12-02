/* Bangladesh six-layer cascading import duty engine (SRS §4.4, FR-CUS-001/002).
 *
 *   AV  = CIF(FX) × FX_customs + 1 % landing charge
 *   CD  = AV × rCD             RD = AV × rRD
 *   SD  = (AV + CD + RD) × rSD
 *   VAT = (AV + CD + RD + SD) × rVAT
 *   AT  = (AV + CD + RD + SD) × rAT
 *   AIT = AV × rAIT
 *
 * Exact fixed-point arithmetic in paisa using BigInt, ROUND_HALF_UP per
 * component, matching the SRS golden tests (TC1 96.10 % TTI, TC2 27.85 %).
 * Rates come from effective-dated tables; nothing here is hard-coded except
 * the formula itself. */
import type { DutyRates, DutyResult, HsTariff, AtRate, ImporterClass } from "./types"

const B = (n: number | string) => BigInt(n)
const ZERO = B(0)
const TWO = B(2)
const TEN_K = B(10000)
const MILLION = B(1000000)

const divHalfUp = (a: bigint, b: bigint) => (a * TWO + b) / (TWO * b)
const bp = (pct: number) => B(Math.round(pct * 100))
const toBdt = (paisa: bigint) => Number(paisa) / 100

export interface DutyInput {
  fob: number
  freight: number
  /** Declared insurance in foreign currency. Leave null to apply the notional rate. */
  insurance: number | null
  fx: number
  rates: DutyRates
  /** Notional insurance when undeclared, % of FOB (default 1 %). */
  notionalInsurancePct?: number
  landingPct?: number
  /** Section 18(1): consignments ≤ Tk 4,000 are duty-free. */
  smallConsignmentThresholdBdt?: number
}

export interface DutyBreakdown extends DutyResult {
  insurance_used: number
  insurance_notional: boolean
  small_consignment_exempt: boolean
  border_cash_bdt: number
  /** CD + RD + SD: permanent landed cost. VAT/AT/AIT are recoverable credits. */
  permanent_cost_bdt: number
  recoverable_bdt: number
  landed_cost_bdt: number
}

export function computeDuty(input: DutyInput): DutyBreakdown {
  const notionalPct = input.notionalInsurancePct ?? 1
  const insuranceNotional = input.insurance == null || input.insurance === 0
  const insurance = insuranceNotional ? Math.round(input.fob * notionalPct) / 100 : (input.insurance as number)

  const cents = B(Math.round((input.fob + input.freight + insurance) * 100))
  const fxMicro = B(Math.round(input.fx * 1e6))
  const cif = divHalfUp(cents * fxMicro, MILLION)
  const av = cif + divHalfUp(cif * bp(input.landingPct ?? 1), TEN_K)

  const threshold = B(Math.round((input.smallConsignmentThresholdBdt ?? 4000) * 100))
  const exempt = av <= threshold
  const r = input.rates
  const c = (base: bigint, pct: number) => (exempt ? ZERO : divHalfUp(base * bp(pct), TEN_K))

  const cd = c(av, r.cd)
  const rd = c(av, r.rd)
  const sd = c(av + cd + rd, r.sd)
  const vatBase = av + cd + rd + sd
  const vat = c(vatBase, r.vat)
  const at = c(vatBase, r.at)
  const ait = c(av, r.ait)
  const total = cd + rd + sd + vat + at + ait
  const permanent = cd + rd + sd

  return {
    cif_bdt: toBdt(cif),
    av_bdt: toBdt(av),
    cd: toBdt(cd),
    rd: toBdt(rd),
    sd: toBdt(sd),
    vat: toBdt(vat),
    at: toBdt(at),
    ait: toBdt(ait),
    total: toBdt(total),
    // total / av × 100, kept to 4 decimals before converting to Number
    tti_pct: av === ZERO ? 0 : Number((total * MILLION) / av) / 10000,
    insurance_used: insurance,
    insurance_notional: insuranceNotional,
    small_consignment_exempt: exempt,
    border_cash_bdt: toBdt(total),
    permanent_cost_bdt: toBdt(permanent),
    recoverable_bdt: toBdt(vat + at + ait),
    landed_cost_bdt: toBdt(av + permanent),
  }
}

/** Two-decimal TTI as shown in the SRS (96.10 %). */
export const tti = (d: DutyResult) => Math.round(d.tti_pct * 100) / 100

/** FR-CUS-002: resolve AT by importer class and effective date. */
export function resolveRates(tariff: HsTariff, atRates: AtRate[], importerClass: ImporterClass, onDate: string): DutyRates & { at_source: string } {
  const row = atRates.find((a) => a.importer_class === importerClass && a.valid_from <= onDate && onDate <= a.valid_to)
  const exempt = importerClass === "SRO_EXEMPT"
  return {
    cd: exempt ? 0 : tariff.cd,
    rd: exempt ? 0 : tariff.rd,
    sd: exempt ? 0 : tariff.sd,
    vat: exempt ? 0 : tariff.vat,
    ait: exempt ? 0 : tariff.ait,
    at: row?.rate ?? 0,
    at_source: row ? `${row.importer_class} (${row.valid_from} → ${row.valid_to})` : "no effective AT row",
  }
}

export function tariffOn(tariffs: HsTariff[], hs: string, onDate: string) {
  return tariffs.find((t) => t.hs_code === hs && t.valid_from <= onDate && onDate <= t.valid_to) ?? null
}
