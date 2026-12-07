"use client"

/* The signed-in user's own profile: personal details and password. */
import { getDB, mutate } from "./store"
import type { EffectivePermissions } from "./rbac"
import type { Problem } from "./workflow"

const problem = (status: number, title: string, detail: string, code: string): Problem => ({ status, title, detail, code })

export function updateMyProfile(f: { name: string; title: string }, p: EffectivePermissions) {
  const me = getDB().users.find((u) => u.id === p.user.id)
  if (!me) return problem(404, "Account not found", "Your account isn’t in this browser’s data.", "NOT_FOUND")
  const name = f.name.trim(), title = f.title.trim()
  if (name === me.name && title === me.title) return problem(422, "Nothing changed", "Edit your name or job title first.", "VALIDATION")
  mutate((d) => {
    const u = d.users.find((x) => x.id === me.id)!
    u.name = name
    u.title = title
    // Keep the HR record's name in step.
    for (const e of d.employees) if (e.user_id === me.id) e.name = name
  }, { actor_id: p.user.id, action: "AUTH.PROFILE.UPDATE", entity: "rbac.users", entity_ref: me.email, before: { name: me.name, title: me.title }, after: { name, title } })
  return null
}

/** Demo: passwords aren't stored in the browser; the change is validated and audited. The backend will hash and store it. */
export function changeMyPassword(current: string, next: string, p: EffectivePermissions) {
  if (!current) return problem(422, "Current password required", "Enter your current password.", "VALIDATION")
  if (next === current) return problem(422, "Same password", "Choose a password you haven’t just used.", "VALIDATION")
  mutate(() => {}, { actor_id: p.user.id, action: "AUTH.PASSWORD.CHANGE", entity: "rbac.users", entity_ref: p.user.email })
  return null
}
