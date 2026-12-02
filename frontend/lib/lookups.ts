"use client"

import { useMemo } from "react"
import { reference, type DB } from "./seed"
import { useDB } from "./store"
import { useSession } from "@/components/erp/session"
import type { EffectivePermissions } from "./rbac"
import type { Job } from "./types"

const byId = <T extends { id: string }>(rows: T[]) => new Map(rows.map((r) => [r.id, r]))

export function buildIndex(db: DB) {
  return {
    party: byId(db.parties),
    user: byId(db.users),
    job: byId(db.jobs),
    branch: byId(reference.branches),
    port: new Map(reference.ports.map((p) => [p.code, p])),
    location: new Map(reference.locations.map((l) => [l.locode, l])),
    vehicle: byId(db.vehicles),
    employee: byId(db.employees),
    trip: byId(db.trips),
    invoice: byId(db.invoices),
    warehouse: byId(db.warehouses),
    inventory: byId(db.inventory_lots),
    declarationByJob: new Map(db.declarations.map((d) => [d.job_id, d])),
    costByJob: new Map(db.job_costs.map((c) => [c.job_id, c])),
    tariff: new Map(db.hs_tariffs.map((t) => [t.hs_code, t])),
    lineSchedule: new Map(db.line_detention.map((l) => [l.carrier_id, l])),
    portTariff: new Map(db.port_tariffs.map((t) => [t.port_code, t])),
  }
}
export type Index = ReturnType<typeof buildIndex>

export function useIndex() {
  const db = useDB()
  return useMemo(() => buildIndex(db), [db])
}

/** Human label for a UN/LOCODE or port code. */
export const placeName = (ix: Index, code: string) => ix.port.get(code)?.short ?? ix.location.get(code)?.name ?? code

/* ---------------- ABAC scoping (mirrors RBACQuerysetMixin, RBAC-007) ---------------- */

/** Fail-closed: no scope attributes → no rows. */
export function scopeJobs(jobs: Job[], p: EffectivePermissions | null): Job[] {
  if (!p) return []
  if (p.user.account_class === "PORTAL") {
    if (!p.user.party_id) return []
    if (p.role.id === "portal_customer") return jobs.filter((j) => j.customer_id === p.user.party_id)
    if (p.role.id === "portal_agent") return jobs.filter((j) => j.origin.startsWith("CN")) // origin-agent jobs
    return []
  }
  if (p.user.branch_ids.length === 0) return []
  return jobs.filter((j) => p.user.branch_ids.includes(j.branch_id))
}

export function useScopedJobs() {
  const db = useDB()
  const { perms } = useSession()
  return useMemo(() => scopeJobs(db.jobs, perms), [db.jobs, perms])
}

export function useScopedJobIds() {
  const jobs = useScopedJobs()
  return useMemo(() => new Set(jobs.map((j) => j.id)), [jobs])
}
