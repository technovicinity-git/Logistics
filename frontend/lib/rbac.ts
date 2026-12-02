/* RBAC / ABAC / BOPLA helpers shared by the BFF route handlers and the UI.
 *
 * In production these decisions are made by DRF (Gates 2–4, SRS §3.2). The
 * frontend only uses the effective-permission manifest to decide what to
 * render (Gate 1); it is never the security boundary. */
import { reference } from "./seed"
import type { ModuleKey, Role, User } from "./types"

export interface EffectivePermissions {
  user: Pick<User, "id" | "name" | "email" | "title" | "role_id" | "account_class" | "branch_ids" | "port_codes" | "service_lines" | "warehouse_ids" | "party_id" | "max_approval_amount_bdt" | "mfa_enabled">
  role: Pick<Role, "id" | "name" | "class" | "mfa_required" | "margin_view" | "modules">
  capabilities: string[]
  policy_version: number
  mfa_verified_at: string | null
}

export const MODULES: { key: ModuleKey; name: string; short: string }[] = [
  { key: "M1", name: "CRM, Rates & Quotation", short: "CRM" },
  { key: "M2", name: "Jobs, Documents & Permits", short: "Jobs" },
  { key: "M3", name: "Freight & Tracking", short: "Freight" },
  { key: "M4", name: "Customs & Port", short: "Customs" },
  { key: "M5", name: "Transport & Delivery", short: "Transport" },
  { key: "M6", name: "Warehousing & CBMS", short: "Warehouse" },
  { key: "M7", name: "Billing, Accounts & Closing", short: "Finance" },
  { key: "M8", name: "MIS, Fleet, HR & Compliance", short: "Management" },
]

export const roleById = (id: string) => reference.roles.find((r) => r.id === id)

export function buildManifest(user: User, mfaVerifiedAt: string | null): EffectivePermissions {
  const role = roleById(user.role_id)!
  return {
    user: {
      id: user.id, name: user.name, email: user.email, title: user.title, role_id: user.role_id, account_class: user.account_class,
      branch_ids: user.branch_ids, port_codes: user.port_codes, service_lines: user.service_lines, warehouse_ids: user.warehouse_ids,
      party_id: user.party_id, max_approval_amount_bdt: user.max_approval_amount_bdt, mfa_enabled: user.mfa_enabled,
    },
    role: { id: role.id, name: role.name, class: role.class, mfa_required: role.mfa_required, margin_view: role.margin_view, modules: role.modules },
    capabilities: role.capabilities,
    policy_version: 42,
    mfa_verified_at: mfaVerifiedAt,
  }
}

export const hasCap = (p: EffectivePermissions | null | undefined, cap: string) => !!p?.capabilities.includes(cap)
export const moduleVisible = (p: EffectivePermissions | null | undefined, m: ModuleKey) => !!p && p.role.modules[m] !== "—"
/** BOPLA: commercial margins and buy-rates (SRS §3.2 Gate 4, RBAC-006). */
export const canSeeMargin = (p: EffectivePermissions | null | undefined) => hasCap(p, "finance.job_cost.view_margin")

/** RBAC-008: step-up MFA needed for disbursements above BDT 500,000. */
export const STEP_UP_THRESHOLD_BDT = 500_000

/** Maker-checker guard. Returns a problem-detail style message, or null if allowed. */
export function sodViolation(ruleId: string, actorId: string, makerId: string | null | undefined) {
  if (!makerId || actorId !== makerId) return null
  const rule = reference.sod_rules.find((r) => r.id === ruleId)
  return `Segregation of Duties violation (${ruleId}): the same user cannot both "${rule?.maker}" and "${rule?.checker}". ${rule?.guard ?? ""}`
}

export function approvalLimitViolation(p: EffectivePermissions, amount: number) {
  if (amount <= p.user.max_approval_amount_bdt) return null
  return `Amount exceeds your approval ceiling (max_approval_amount_bdt = ${p.user.max_approval_amount_bdt.toLocaleString("en-IN")}).`
}

/** Where each persona lands after login. */
export function homeFor(roleId: string) {
  if (roleId === "driver") return "/field"
  if (roleId.startsWith("portal_")) return "/portal"
  return "/"
}
