"use client"

import { useActionState, useTransition } from "react"
import { login, type LoginState } from "@/app/actions/auth"
import usersJson from "@/data/users.json"
import rolesJson from "@/data/roles.json"
import { initials } from "@/lib/format"
import { canSignIn, ROLES_ENFORCED } from "@/lib/access-mode"
import { cn } from "@/lib/utils"
import { useZodForm, ZForm, ZInput, ZSubmit } from "@/components/erp/rhf"
import { loginSchema } from "@/lib/validation"
import { LogoMark } from "@/components/erp/logo"

const seedDB = { users: usersJson.filter((u) => canSignIn(u.role_id)) }
const reference = { roles: rolesJson }
const initial: LoginState = { error: null, needsMfa: false, email: "" }

export function LoginForm() {
  const [state, action, pending] = useActionState(login, initial)
  const [, startTransition] = useTransition()
  const form = useZodForm(loginSchema, { email: state.email, password: "" })
  const email = String(form.watch("email") ?? "")
  const setEmail = (e: string) => form.setValue("email", e, { shouldValidate: true })

  return (
    <div className="w-full max-w-lg space-y-6">
      <div>
        <LogoMark className="mb-4 size-12 lg:hidden" />
        <h2 className="text-2xl font-semibold tracking-tight">Sign in</h2>
        <p className="text-sm text-muted-foreground">
          {ROLES_ENFORCED ? "Pick a demo persona or type an email." : "Pick an account or type an email. What each person can do is set by the administrator on Administration → Permissions."} Any password works.
        </p>
      </div>

      <ZForm
        form={form}
        className="space-y-4"
        onSubmit={(v) => {
          const fd = new FormData()
          fd.set("email", v.email)
          fd.set("password", v.password)
          startTransition(() => action(fd))
        }}
      >
        <ZInput name="email" label="Work email" type="email" autoComplete="username" placeholder="name@company.com" />
        <ZInput name="password" label="Password" type="password" autoComplete="current-password" placeholder="Any password works in the demo" />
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
