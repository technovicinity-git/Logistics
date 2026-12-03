"use client"

/* Administration actions: user lifecycle, delegation revocation and
 * effective-dated configuration (RBAC-001…010, NFR config versioning). */
import { getDB, mutate, newId, nowISO } from "./store"
import type { ServiceLine, User } from "./types"
import type { EffectivePermissions } from "./rbac"
import type { Problem } from "./workflow"

const problem = (status: number, title: string, detail: string, code: string): Problem => ({ status, title, detail, code })
const needCap = (p: EffectivePermissions, cap: string) => (p.capabilities.includes(cap) ? null : problem(403, "Forbidden", `Missing capability ${cap}.`, "RBAC_CAPABILITY_MISSING"))
const dayBefore = (d: string) => new Date(Date.parse(d) - 86_400_000).toISOString().slice(0, 10)

export function setUserStatus(userId: string, status: "ACTIVE" | "DISABLED", p: EffectivePermissions) {
  const err = needCap(p, "rbac.user.create")
  if (err) return err
  if (userId === p.user.id) return problem(409, "Not on yourself", "You can’t disable your own account.", "RBAC_SELF_ACTION")
  const u = getDB().users.find((x) => x.id === userId)!
  mutate((d) => {
    d.users.find((x) => x.id === userId)!.status = status
  }, { actor_id: p.user.id, action: status === "ACTIVE" ? "RBAC.USER.ENABLE" : "RBAC.USER.DISABLE", entity: "rbac.users", entity_ref: u.email, before: { status: u.status }, after: { status }, reason_code: "SESSIONS_REVOKED" })
  return null
}

export function revokeDelegation(id: string, p: EffectivePermissions) {
  const err = needCap(p, "rbac.role.assign")
  if (err) return err
  mutate((d) => {
    const x = d.delegations.find((y) => y.id === id)!
    x.status = "REVOKED"
    x.valid_until = nowISO()
  }, { actor_id: p.user.id, action: "RBAC.DELEGATION.REVOKE", entity: "rbac.delegations", entity_ref: id.slice(0, 8) })
  return null
}

/** New FX version: closes the current row the day before and opens a new one (never overwrites history). */
export function addFxRate(currency: string, type: "CUSTOMS" | "BANK", rate: number, from: string, p: EffectivePermissions) {
  const err = needCap(p, "config.tariff.manage")
  if (err) return err
  if (!(rate > 0) || !from) return problem(422, "Rate and effective date required", "", "VALIDATION")
  const cur = getDB().fx_rates.find((f) => f.currency === currency && f.type === type && !f.valid_to)
  if (cur && from <= cur.valid_from) return problem(409, "Overlapping version", `The new version must start after ${cur.valid_from}.`, "CONFIG_OVERLAP")
  mutate((d) => {
    const c = d.fx_rates.find((f) => f.currency === currency && f.type === type && !f.valid_to)
    if (c) c.valid_to = dayBefore(from)
    d.fx_rates.unshift({ currency, type, rate_bdt: rate, valid_from: from, valid_to: null })
  }, { actor_id: p.user.id, action: "CONFIG.FX.VERSION", entity: "config.fx_rates", entity_ref: `${currency}/${type}`, before: cur ? { rate: cur.rate_bdt } : null, after: { rate, valid_from: from } })
  return null
}

/* ---------------- user lifecycle: create / update / delete ---------------- */

export interface UserInput {
  name: string
  email: string
  title: string
  role_id: string
  branch_ids: string[]
  port_codes: string[]
  service_lines: ServiceLine[]
  warehouse_ids: string[]
  party_id: string | null
  max_approval_amount_bdt: number
  mfa_enabled: boolean
  valid_until: string | null
}

const isPortalRole = (roleId: string) => roleId.startsWith("portal_")

function checkUser(f: UserInput, selfId: string | null) {
  const db = getDB()
  const email = f.email.trim().toLowerCase()
  if (db.users.some((u) => u.id !== selfId && u.email.toLowerCase() === email)) return problem(409, "Email already used", `${f.email} belongs to another account.`, "DUPLICATE")
  if (isPortalRole(f.role_id) && !f.party_id) return problem(422, "Party required", "A portal account must be linked to its customer, agent or vendor.", "VALIDATION")
  if (!isPortalRole(f.role_id) && !f.branch_ids.length) return problem(422, "Branch required", "Give the user at least one branch.", "VALIDATION")
  return null
}

export function createUser(f: UserInput, p: EffectivePermissions) {
  const err = needCap(p, "rbac.user.create") ?? checkUser(f, null)
  if (err) return { id: null, error: err }
  const id = newId()
  const now = nowISO()
  const db = getDB()
  mutate((d) => {
    d.users.push({
      ...f, id, email: f.email.trim().toLowerCase(), account_class: isPortalRole(f.role_id) ? "PORTAL" : "INTERNAL",
      status: "ACTIVE", valid_from: now, last_login_at: "", demo_order: Math.max(0, ...db.users.map((u) => u.demo_order)) + 1,
    })
  }, { actor_id: p.user.id, action: "RBAC.USER.CREATE", entity: "rbac.users", entity_ref: f.email, after: { role: f.role_id, branches: f.branch_ids.length } })
  return { id, error: null }
}

export function updateUser(userId: string, f: UserInput, p: EffectivePermissions) {
  const err = needCap(p, "rbac.user.create") ?? checkUser(f, userId)
  if (err) return err
  const u = getDB().users.find((x) => x.id === userId)
  if (!u) return problem(404, "Not found", "That user no longer exists.", "NOT_FOUND")
  if (userId === p.user.id && f.role_id !== u.role_id) return problem(409, "Not on yourself", "You can’t change your own role.", "RBAC_SELF_ACTION")
  mutate((d) => {
    const x = d.users.find((y) => y.id === userId)!
    Object.assign(x, f, { email: f.email.trim().toLowerCase(), account_class: isPortalRole(f.role_id) ? "PORTAL" : "INTERNAL" })
  }, { actor_id: p.user.id, action: "RBAC.USER.UPDATE", entity: "rbac.users", entity_ref: u.email, before: { role: u.role_id, ceiling: u.max_approval_amount_bdt }, after: { role: f.role_id, ceiling: f.max_approval_amount_bdt } })
  return null
}

/** Where a user is referenced (audit trail, documents, approvals…). A referenced account can only be disabled. */
export function userReferences(userId: string) {
  const db = getDB()
  const audit = db.audit_events.filter((e) => e.actor_id === userId).length
  const { users: _u, audit_events: _a, ...rest } = db
  void _u
  void _a
  const elsewhere = JSON.stringify(rest).split(userId).length - 1
  return { audit, elsewhere, total: audit + elsewhere }
}

export function deleteUser(userId: string, p: EffectivePermissions) {
  const err = needCap(p, "rbac.user.create")
  if (err) return err
  if (userId === p.user.id) return problem(409, "Not on yourself", "You can’t delete your own account.", "RBAC_SELF_ACTION")
  const u = getDB().users.find((x) => x.id === userId)
  if (!u) return problem(404, "Not found", "That user no longer exists.", "NOT_FOUND")
  const refs = userReferences(userId)
  if (refs.total) return problem(409, "User has history", `${u.name} appears in ${refs.total} record(s) (audit trail, documents, approvals). Disable the account instead, so the history stays traceable.`, "USER_REFERENCED")
  mutate((d) => {
    d.users = d.users.filter((x) => x.id !== userId)
  }, { actor_id: p.user.id, action: "RBAC.USER.DELETE", entity: "rbac.users", entity_ref: u.email, before: { name: u.name, role: u.role_id } })
  return null
}

export const userToInput = (u: User): UserInput => ({
  name: u.name, email: u.email, title: u.title, role_id: u.role_id, branch_ids: u.branch_ids, port_codes: u.port_codes, service_lines: u.service_lines,
  warehouse_ids: u.warehouse_ids, party_id: u.party_id, max_approval_amount_bdt: u.max_approval_amount_bdt, mfa_enabled: u.mfa_enabled, valid_until: u.valid_until,
})
