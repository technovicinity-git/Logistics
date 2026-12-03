"use client"

import { createContext, use, useEffect, useState, type ReactNode } from "react"
import { ShieldXIcon } from "lucide-react"
import type { EffectivePermissions } from "@/lib/rbac"
import { actsAs, canSeeMargin, hasCap, moduleVisible, sodLocked } from "@/lib/rbac"
import type { ModuleKey, PageAction } from "@/lib/types"
import { useDB } from "@/lib/store"
import { capAction, pageAllows, pageFor } from "@/lib/page-perms"
import { NAV } from "./nav"

const ALL_HREFS = NAV.flatMap((g) => g.items.map((i) => i.href))
import { Skeleton } from "@/components/ui/skeleton"

interface SessionCtx {
  perms: EffectivePermissions | null
  loading: boolean
  /** Role capability AND (for actions) the admin's page permission on the current page. */
  can: (cap: string) => boolean
  /** Role capability only (no page check), e.g. for building the menu. */
  has: (cap: string) => boolean
  /** Admin page permission: may this user do `action` on page `href`? (null href = current page) */
  canPage: (href: string | null, action: PageAction) => boolean
  sees: (m: ModuleKey) => boolean
  margin: boolean
  setMfaVerified: (iso: string) => void
  /** True when the signed-in user prepared this record and so can't check it (maker-checker). */
  ownWork: (makerId: string | null | undefined) => boolean
  /** Role-specific duty (always true while roles are not enforced). */
  actsAs: (...roles: string[]) => boolean
}

const Ctx = createContext<SessionCtx | null>(null)

/** Hydrates the capability manifest from the BFF (Gate 1 capability hydration). */
export function SessionProvider({ children }: { children: ReactNode }) {
  const [perms, setPerms] = useState<EffectivePermissions | null>(null)
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    let alive = true
    fetch("/api/auth/me/effective-permissions", { cache: "no-store" })
      .then(async (r) => {
        if (r.status === 401) {
          window.location.href = "/login"
          return null
        }
        return (await r.json()) as EffectivePermissions
      })
      .then((p) => {
        if (alive && p) setPerms(p)
      })
      .finally(() => alive && setLoading(false))
    return () => {
      alive = false
    }
  }, [])

  const db = useDB()
  const here = () => (typeof window === "undefined" ? null : pageFor(window.location.pathname, ALL_HREFS))
  const canPage = (href: string | null, action: PageAction) => pageAllows(db, perms, href ?? here(), action)
  const value: SessionCtx = {
    perms,
    loading,
    can: (cap) => {
      if (!hasCap(perms, cap)) return false
      const action = capAction(cap)
      return action === "view" || canPage(null, action)
    },
    has: (cap) => hasCap(perms, cap),
    canPage,
    sees: (m) => moduleVisible(perms, m),
    margin: canSeeMargin(perms),
    ownWork: (makerId) => sodLocked(perms, makerId),
    actsAs: (...roles) => actsAs(perms, ...roles),
    setMfaVerified: (iso) => setPerms((p) => (p ? { ...p, mfa_verified_at: iso } : p)),
  }
  return <Ctx value={value}>{children}</Ctx>
}

export function useSession() {
  const c = use(Ctx)
  if (!c) throw new Error("useSession must be used inside SessionProvider")
  return c
}

/** Page permission check that also works outside the ERP shell (always true there). */
export function usePageAllows(action: PageAction, href: string | null = null) {
  const c = use(Ctx)
  return c ? c.canPage(href, action) : true
}

/** Renders children only when the capability is present. */
export function Can({ cap, children, fallback = null }: { cap: string | string[]; children: ReactNode; fallback?: ReactNode }) {
  const { can } = useSession()
  const caps = Array.isArray(cap) ? cap : [cap]
  return caps.some(can) ? <>{children}</> : <>{fallback}</>
}

export function Forbidden({ what = "this page" }: { what?: string }) {
  return (
    <div className="mx-auto mt-16 flex max-w-md flex-col items-center gap-3 rounded-xl border bg-card p-8 text-center">
      <ShieldXIcon className="size-10 text-destructive" aria-hidden />
      <h2 className="text-lg font-semibold">403 — Not permitted</h2>
      <p className="text-sm text-muted-foreground">
        You don’t have access to {what}. An administrator can grant it on Administration → Permissions.
      </p>
    </div>
  )
}

/** Page-level guard: shows a skeleton while the manifest loads, then 403 or the page. */
export function Guard({ cap, module, children }: { cap?: string | string[]; module?: ModuleKey; children: ReactNode }) {
  const { loading, can, sees, perms, canPage } = useSession()
  if (loading || !perms)
    return (
      <div className="space-y-3 p-1">
        <Skeleton className="h-8 w-64" />
        <Skeleton className="h-24 w-full" />
        <Skeleton className="h-64 w-full" />
      </div>
    )
  const caps = cap ? (Array.isArray(cap) ? cap : [cap]) : []
  const ok = (module ? sees(module) : true) && (caps.length === 0 || caps.some(can)) && canPage(null, "view")
  return ok ? <>{children}</> : <Forbidden />
}
