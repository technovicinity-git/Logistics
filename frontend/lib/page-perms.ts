"use client"

/* Page-by-page access chosen by the administrator on Administration → Permissions.
 * A user with no saved entry keeps role-based access; Super Admins always have everything.
 * The browser hides what isn't allowed; in production the API enforces the same matrix. */
import type { DB } from "./seed"
import type { PageAction, PagePermission } from "./types"
import type { EffectivePermissions } from "./rbac"
import { getDB, mutate, nowISO } from "./store"
import type { Problem } from "./workflow"

export const PAGE_ACTIONS: { key: PageAction; label: string; hint: string }[] = [
  { key: "view", label: "View", hint: "Open the page and see its data" },
  { key: "create", label: "Create", hint: "Add new records, upload, submit, request" },
  { key: "update", label: "Update", hint: "Edit, record progress, verify, assign" },
  { key: "delete", label: "Delete", hint: "Delete, cancel, waive, terminate" },
  { key: "approve", label: "Approve", hint: "Approve, finalize, close, pay, override" },
  { key: "export", label: "Export", hint: "Download CSV / files" },
]

export const FULL: PageAction[] = PAGE_ACTIONS.map((a) => a.key)

/** Which page owns a URL: the longest menu href that matches it ("/" only matches itself). */
export function pageFor(pathname: string, hrefs: string[]) {
  let best: string | null = null
  for (const h of hrefs) {
    const hit = h === "/" ? pathname === "/" : pathname === h || pathname.startsWith(h + "/")
    if (hit && (!best || h.length > best.length)) best = h
  }
  // Job detail pages (/jobs/<id>) belong to "Job files".
  if (!best && /^\/jobs\/[^/]+/.test(pathname)) best = "/jobs"
  return best
}

/** What kind of action a capability performs, from its last segment(s). */
export function capAction(cap: string): PageAction {
  const c = cap.toLowerCase()
  if (/(^|\.)(view|use|home|read|list|dashboard)(\.|$)|view_/.test(c)) return "view"
  if (/export|download/.test(c)) return "export"
  if (/delete|waive|cancel|terminate|purge|revoke|writeoff|reject/.test(c)) return "delete"
  if (/approve|finalize|close|override|disburse|release|pay|lock/.test(c)) return "approve"
  if (/create|request|submit|upload|apply|capture|book|draft|prepare|plan|raise|file|pod/.test(c)) return "create"
  return "update"
}

export const configFor = (db: DB, userId: string | undefined) => (userId ? (db.page_permissions ?? []).find((x) => x.user_id === userId) : undefined)

/** Is `action` allowed on page `href` for this user? Unconfigured users and super admins: yes. */
export function pageAllows(db: DB, p: EffectivePermissions | null, href: string | null, action: PageAction) {
  if (!p || p.role.id === "super_admin" || !href) return true
  const cfg = configFor(db, p.user.id)
  if (!cfg) return true
  const acts = cfg.pages[href] ?? []
  return acts.includes(action) && (action === "view" || acts.includes("view"))
}

const problem = (status: number, title: string, detail: string, code: string): Problem => ({ status, title, detail, code })

export function savePagePermissions(userId: string, pages: Record<string, PageAction[]>, p: EffectivePermissions) {
  if (!p.capabilities.includes("rbac.role.assign") && !p.capabilities.includes("rbac.user.create")) return problem(403, "Forbidden", "Only an administrator can change permissions.", "RBAC_CAPABILITY_MISSING")
  if (userId === p.user.id) return problem(409, "Not on yourself", "Ask another administrator to change your own access.", "RBAC_SELF_ACTION")
  const db = getDB()
  const u = db.users.find((x) => x.id === userId)
  if (!u) return problem(404, "Not found", "That user no longer exists.", "NOT_FOUND")
  if (u.role_id === "super_admin") return problem(409, "Super Admin", "Super Admins always have full access.", "STATE_INVALID")
  // Anything other than View implies View.
  const clean: Record<string, PageAction[]> = {}
  for (const [href, acts] of Object.entries(pages)) if (acts.length) clean[href] = acts.includes("view") ? acts : ["view", ...acts]
  const before = configFor(db, userId)
  const row: PagePermission = { user_id: userId, pages: clean, updated_by: p.user.id, updated_at: nowISO() }
  mutate((d) => {
    d.page_permissions = [...(d.page_permissions ?? []).filter((x) => x.user_id !== userId), row]
  }, { actor_id: p.user.id, action: "RBAC.PAGE_PERMISSIONS.SET", entity: "rbac.page_permissions", entity_ref: u.email, before: before ? { pages: Object.keys(before.pages).length } : null, after: { pages: Object.keys(clean).length } })
  return null
}

/** Back to role-based access (removes the custom matrix). */
export function resetPagePermissions(userId: string, p: EffectivePermissions) {
  if (!p.capabilities.includes("rbac.role.assign") && !p.capabilities.includes("rbac.user.create")) return problem(403, "Forbidden", "Only an administrator can change permissions.", "RBAC_CAPABILITY_MISSING")
  const u = getDB().users.find((x) => x.id === userId)
  if (!u) return problem(404, "Not found", "That user no longer exists.", "NOT_FOUND")
  mutate((d) => {
    d.page_permissions = (d.page_permissions ?? []).filter((x) => x.user_id !== userId)
  }, { actor_id: p.user.id, action: "RBAC.PAGE_PERMISSIONS.RESET", entity: "rbac.page_permissions", entity_ref: u.email })
  return null
}
