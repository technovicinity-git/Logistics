"use client"

/* Project-wide settings (Administration → Settings): company profile and system preferences. */
import { getDB, mutate } from "./store"
import type { DB } from "./seed"
import type { EffectivePermissions } from "./rbac"
import type { Problem } from "./workflow"

export interface CompanySettings {
  name: string
  legal_name: string
  bin: string
  tin: string
  address: string
  phone: string
  email: string
  website: string
  invoice_footer: string
  /** 1–12; Bangladesh fiscal year starts in July. */
  fiscal_year_start_month: number
  quote_validity_days: number
  invoice_due_days: number
  session_timeout_min: number
}

export const DEFAULT_COMPANY: CompanySettings = {
  name: "Logistics ERP (demo company)",
  legal_name: "Logistics ERP Bangladesh Ltd",
  bin: "000123456-0101",
  tin: "123456789012",
  address: "House 12, Road 7, Gulshan-1, Dhaka 1212",
  phone: "+8801711000100",
  email: "info@logistics-erp.example.com",
  website: "https://logistics-erp.example.com",
  invoice_footer: "Payment by BEFTN / RTGS to the account on the invoice. VAT registered under BIN shown above.",
  fiscal_year_start_month: 7,
  quote_validity_days: 15,
  invoice_due_days: 30,
  session_timeout_min: 30,
}

export const companyOf = (db: DB): CompanySettings => ({ ...DEFAULT_COMPANY, ...(db.company_settings ?? {}) })

const problem = (status: number, title: string, detail: string, code: string): Problem => ({ status, title, detail, code })

export function saveCompanySettings(patch: Partial<CompanySettings>, p: EffectivePermissions) {
  if (!p.capabilities.includes("rbac.user.create") && !p.capabilities.includes("rbac.role.assign")) return problem(403, "Forbidden", "Only an administrator can change settings.", "RBAC_CAPABILITY_MISSING")
  const cur = companyOf(getDB())
  const next = { ...cur, ...patch }
  const changed = (Object.keys(patch) as (keyof CompanySettings)[]).filter((k) => cur[k] !== next[k])
  if (!changed.length) return problem(422, "Nothing changed", "Change a value before saving.", "VALIDATION")
  mutate((d) => {
    d.company_settings = next
  }, { actor_id: p.user.id, action: "CONFIG.SETTINGS.UPDATE", entity: "config.settings", entity_ref: changed.join(", "), before: Object.fromEntries(changed.map((k) => [k, cur[k]])), after: Object.fromEntries(changed.map((k) => [k, next[k]])) })
  return null
}
