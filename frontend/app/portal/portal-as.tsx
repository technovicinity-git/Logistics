"use client"

import { createContext, use, useCallback, useState, type ReactNode } from "react"
import type { EffectivePermissions } from "@/lib/rbac"
import type { Problem } from "@/lib/workflow"
import type { PartyType } from "@/lib/types"
import { useDB } from "@/lib/store"
import { useSession } from "@/components/erp/session"
import { useRun } from "@/components/erp/actions"
import { NativeSelect, NativeSelectOptGroup, NativeSelectOption } from "@/components/ui/native-select"

export type PortalKind = "portal_customer" | "portal_agent" | "portal_vendor"

const KIND_PARTY: Record<PortalKind, PartyType> = { portal_customer: "CUSTOMER", portal_agent: "OVERSEAS_AGENT", portal_vendor: "TRUCK_VENDOR" }
const KIND_LABEL: Record<PortalKind, string> = { portal_customer: "Customer", portal_agent: "Overseas agent", portal_vendor: "Transport vendor" }

interface PortalAs {
  kind: PortalKind | null
  partyId: string | null
  /** True when an internal Super Admin is viewing the portal on a company's behalf. */
  preview: boolean
  set: (kind: PortalKind, partyId: string) => void
}

const Ctx = createContext<PortalAs | null>(null)

/** Whose portal is shown: the portal user's own company, or the company Super Admin picked. */
export function PortalAsProvider({ children }: { children: ReactNode }) {
  const db = useDB()
  const { perms } = useSession()
  const firstCustomer = db.parties.find((p) => p.type === "CUSTOMER")?.id ?? null
  const [picked, setPicked] = useState<{ kind: PortalKind; partyId: string | null }>({ kind: "portal_customer", partyId: null })
  const own = perms?.role.class === "PORTAL"
  const value: PortalAs = own
    ? { kind: perms.role.id as PortalKind, partyId: perms.user.party_id, preview: false, set: () => {} }
    : { kind: perms ? picked.kind : null, partyId: picked.partyId ?? firstCustomer, preview: !!perms, set: (kind, partyId) => setPicked({ kind, partyId }) }
  return <Ctx value={value}>{children}</Ctx>
}

export function usePortalAs() {
  const c = use(Ctx)
  if (!c) throw new Error("usePortalAs must be used inside PortalAsProvider")
  return c
}

/** useRun for portal actions: the action runs on behalf of the company being viewed. */
export function usePortalRun() {
  const run = useRun()
  const { partyId } = usePortalAs()
  return useCallback(
    (action: (p: EffectivePermissions) => Problem | null, success: string) =>
      run((p) => action(p.user.party_id ? p : { ...p, user: { ...p.user, party_id: partyId } }), success),
    [run, partyId],
  )
}

/** Picker shown to Super Admin in the portal header. */
export function PortalAsPicker() {
  const db = useDB()
  const { kind, partyId, preview, set } = usePortalAs()
  if (!preview || !kind) return null
  return (
    <label className="flex items-center gap-2 text-xs text-muted-foreground">
      View as
      <NativeSelect
        size="sm"
        className="min-w-56"
        aria-label="View the portal as"
        value={`${kind}|${partyId ?? ""}`}
        onChange={(e) => {
          const [k, id] = e.target.value.split("|")
          set(k as PortalKind, id)
        }}
      >
        {(Object.keys(KIND_PARTY) as PortalKind[]).map((k) => (
          <NativeSelectOptGroup key={k} label={KIND_LABEL[k]}>
            {db.parties
              .filter((p) => p.type === KIND_PARTY[k])
              .map((p) => (
                <NativeSelectOption key={p.id} value={`${k}|${p.id}`}>{p.name}</NativeSelectOption>
              ))}
          </NativeSelectOptGroup>
        ))}
      </NativeSelect>
    </label>
  )
}
