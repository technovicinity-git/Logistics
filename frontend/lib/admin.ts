"use client"

/* Administration actions: user lifecycle, delegation revocation and
 * effective-dated configuration (RBAC-001…010, NFR config versioning). */
import { getDB, mutate, nowISO } from "./store"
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
