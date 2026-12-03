"use client"

import { useActionState, useTransition } from "react"
import { ShieldCheckIcon } from "lucide-react"
import { login, type LoginState } from "@/app/actions/auth"
import usersJson from "@/data/users.json"
import rolesJson from "@/data/roles.json"
import { initials } from "@/lib/format"
import { canSignIn, ROLES_ENFORCED } from "@/lib/access-mode"
import { cn } from "@/lib/utils"
import { useZodForm, ZForm, ZInput, ZSubmit } from "@/components/erp/rhf"
import { loginSchema } from "@/lib/validation"

const seedDB = { users: usersJson.filter((u) => canSignIn(u.role_id)) }
const reference = { roles: rolesJson }
const initial: LoginState = { error: null, needsMfa: false, email: "" }

export function LoginForm() {
  const [state, action, pending] = useActionState(login, initial)
  const [, startTransition] = useTransition()
  const roleOf = (email: string) => reference.roles.find((r) => r.id === seedDB.users.find((u) => u.email.toLowerCase() === email.trim().toLowerCase())?.role_id)
  const schema = loginSchema.superRefine((v, ctx) => {
    if ((roleOf(v.email)?.mfa_required || state.needsMfa) && !v.otp) ctx.addIssue({ code: "custom", path: ["otp"], message: "Enter the 6-digit code from your authenticator" })
  })
  const form = useZodForm(schema, { email: state.email || (seedDB.users[1] ?? seedDB.users[0]).email, password: "demo-password", otp: "" })
  const email = String(form.watch("email") ?? "")
  const role = roleOf(email)
  const setEmail = (e: string) => form.setValue("email", e, { shouldValidate: true })

  return (
    <div className="w-full max-w-lg space-y-6">
      <div>
        <h2 className="text-2xl font-semibold tracking-tight">Sign in</h2>
        <p className="text-sm text-muted-foreground">
          {ROLES_ENFORCED ? "Pick a demo persona or type an email." : "Pick an account or type an email. What each person can do is set by the administrator on Administration → Permissions."} Any password works; MFA code is <span className="font-mono font-medium text-foreground">123456</span>.
        </p>
      </div>

      <ZForm
        form={form}
        className="space-y-4"
        onSubmit={(v) => {
          const fd = new FormData()
          fd.set("email", v.email)
          fd.set("password", v.password)
          fd.set("otp", v.otp)
          startTransition(() => action(fd))
        }}
      >
        <ZInput name="email" label="Work email" type="email" autoComplete="username" />
        <ZInput name="password" label="Password" type="password" autoComplete="current-password" />
        {(state.needsMfa || role?.mfa_required) && (
          <div className="rounded-lg border bg-muted/40 p-3">
            <ZInput
              name="otp"
              label={<span className="flex items-center gap-1.5"><ShieldCheckIcon className="size-4 text-emerald-700" aria-hidden /> Authenticator code (TOTP)</span>}
              inputMode="numeric"
              autoComplete="one-time-code"
              maxLength={6}
              placeholder="6-digit code"
              transform={(x) => x.replace(/\D/g, "").slice(0, 6)}
              hint={`MFA is mandatory for ${role?.name ?? "this role"} (RBAC-008).`}
            />
          </div>
        )}
        {state.error && (
          <p role="alert" className="text-sm text-destructive">
            {state.error}
          </p>
        )}
        <ZSubmit className="w-full" size="lg" disabled={pending}>
          {pending ? "Signing in…" : "Sign in"}
        </ZSubmit>
      </ZForm>

      <div>
        <div className="mb-2 text-xs font-medium text-muted-foreground uppercase">{ROLES_ENFORCED ? "Demo personas" : "Accounts"}</div>
        <div className="grid max-h-72 grid-cols-2 gap-1.5 overflow-y-auto pr-1">
          {seedDB.users.map((u) => {
            const r = reference.roles.find((x) => x.id === u.role_id)!
            return (
              <button
                key={u.id}
                type="button"
                onClick={() => setEmail(u.email)}
                className={cn("flex items-center gap-2 rounded-lg border p-1.5 text-left text-xs hover:bg-muted", u.email === email && "border-primary bg-primary/5 ring-1 ring-primary")}
              >
                <span className={cn("flex size-7 shrink-0 items-center justify-center rounded-full text-[10px] font-semibold", r.class === "PORTAL" ? "bg-amber-100 text-amber-900" : "bg-primary/10 text-primary")}>{initials(u.name)}</span>
                <span className="min-w-0">
                  <span className="block truncate font-medium">{u.name}</span>
                  <span className="block truncate text-muted-foreground">{r.name}</span>
                </span>
              </button>
            )
          })}
        </div>
      </div>
    </div>
  )
}
