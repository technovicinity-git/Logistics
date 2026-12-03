"use client"

import { createContext, use, useCallback, useRef, useState, type ReactNode } from "react"
import { ShieldCheckIcon } from "lucide-react"
import { stepUpMfa } from "@/app/actions/auth"
import type { Problem } from "@/lib/workflow"
import type { EffectivePermissions } from "@/lib/rbac"
import { useSession } from "./session"
import { toast } from "@/components/ui/toast"
import { Button } from "@/components/ui/button"
import { useZodForm, ZForm, ZInput, ZSubmit } from "./rhf"
import { otp, z } from "@/lib/validation"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"

const stepUpSchema = z.object({ code: otp })

type Action = (p: EffectivePermissions) => Problem | null

const Ctx = createContext<{ requestStepUp: () => Promise<EffectivePermissions | null> } | null>(null)

export function StepUpProvider({ children }: { children: ReactNode }) {
  const { perms, setMfaVerified } = useSession()
  const [open, setOpen] = useState(false)
  const form = useZodForm(stepUpSchema, { code: "" })
  const resolver = useRef<((p: EffectivePermissions | null) => void) | null>(null)

  const requestStepUp = useCallback(() => {
    form.reset({ code: "" })
    setOpen(true)
    return new Promise<EffectivePermissions | null>((res) => (resolver.current = res))
  }, [form])

  const close = (p: EffectivePermissions | null) => {
    setOpen(false)
    resolver.current?.(p)
    resolver.current = null
  }

  return (
    <Ctx value={{ requestStepUp }}>
      {children}
      <Dialog open={open} onOpenChange={(o) => !o && close(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <ShieldCheckIcon className="size-5 text-emerald-700" aria-hidden /> Step-up verification
            </DialogTitle>
            <DialogDescription>Approving a disbursement above BDT 500,000 requires re-verifying your authenticator within the last 5 minutes (RBAC-008). Demo code: 123456.</DialogDescription>
          </DialogHeader>
          <ZForm
            form={form}
            onSubmit={async (v) => {
              const r = await stepUpMfa(v.code)
              if (!r.ok) return form.setError("code", { message: r.error ?? "Verification failed" })
              setMfaVerified(r.verifiedAt!)
              close(perms ? { ...perms, mfa_verified_at: r.verifiedAt! } : null)
            }}
            className="space-y-3"
          >
            <ZInput name="code" autoFocus inputMode="numeric" maxLength={6} placeholder="6-digit code" aria-label="Authenticator code" transform={(x) => x.replace(/\D/g, "").slice(0, 6)} />
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => close(null)}>Cancel</Button>
              <ZSubmit>Verify</ZSubmit>
            </DialogFooter>
          </ZForm>
        </DialogContent>
      </Dialog>
    </Ctx>
  )
}

export function showProblem(p: Problem) {
  toast.add({ title: `${p.status} · ${p.title}`, description: `${p.detail}  [${p.code}]`, type: "error", timeout: 9000 })
}

/** Run a workflow action with problem toasts and automatic step-up MFA. */
export function useRun() {
  const { perms, canPage } = useSession()
  const ctx = use(Ctx)
  // Admin page permissions: a page granted View only is read-only.
  const writable = (["create", "update", "delete", "approve"] as const).some((a) => canPage(null, a))
  return useCallback(
    async (action: Action, success: string) => {
      if (!perms) return false
      if (!writable) {
        showProblem({ status: 403, title: "View-only access", detail: "You can view this page but not change anything here. An administrator can grant more on Administration → Permissions.", code: "PAGE_PERMISSION" })
        return false
      }
      let res = action(perms)
      if (res?.code === "MFA_STEP_UP_REQUIRED" && ctx) {
        const verified = await ctx.requestStepUp()
        if (!verified) return false
        res = action(verified)
      }
      if (res) {
        showProblem(res)
        return false
      }
      toast.add({ title: success, type: "success", timeout: 4000 })
      return true
    },
    [perms, ctx, writable],
  )
}
