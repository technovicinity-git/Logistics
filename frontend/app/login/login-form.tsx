"use client"

import { useActionState, useState } from "react"
import { ShieldCheckIcon } from "lucide-react"
import { login, type LoginState } from "@/app/actions/auth"
import usersJson from "@/data/users.json"
import rolesJson from "@/data/roles.json"
import { initials } from "@/lib/format"
import { canSignIn, ROLES_ENFORCED } from "@/lib/access-mode"
import { cn } from "@/lib/utils"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"

const seedDB = { users: usersJson.filter((u) => canSignIn(u.role_id)) }
const reference = { roles: rolesJson }
const initial: LoginState = { error: null, needsMfa: false, email: "" }

export function LoginForm() {
  const [state, action, pending] = useActionState(login, initial)
  const [email, setEmail] = useState(state.email || (seedDB.users[1] ?? seedDB.users[0]).email)
  const selected = seedDB.users.find((u) => u.email === email)
  const role = reference.roles.find((r) => r.id === selected?.role_id)

  return (
    <div className="w-full max-w-lg space-y-6">
      <div>
        <h2 className="text-2xl font-semibold tracking-tight">Sign in</h2>
        <p className="text-sm text-muted-foreground">
          {ROLES_ENFORCED ? "Pick a demo persona or type an email." : "One account, Super Admin, can do everything. Roles will be enforced by the backend."} Any password works; MFA code is <span className="font-mono font-medium text-foreground">123456</span>.
        </p>
      </div>

      <form action={action} className="space-y-4">
        <div className="space-y-1.5">
          <Label htmlFor="email">Work email</Label>
          <Input id="email" name="email" type="email" autoComplete="username" value={email} onChange={(e) => setEmail(e.target.value)} required />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="password">Password</Label>
          <Input id="password" name="password" type="password" autoComplete="current-password" defaultValue="demo-password" required />
        </div>
        {(state.needsMfa || role?.mfa_required) && (
          <div className="space-y-1.5 rounded-lg border bg-muted/40 p-3">
            <Label htmlFor="otp" className="flex items-center gap-1.5">
              <ShieldCheckIcon className="size-4 text-emerald-700" aria-hidden /> Authenticator code (TOTP)
            </Label>
            <Input id="otp" name="otp" inputMode="numeric" autoComplete="one-time-code" maxLength={6} placeholder="6-digit code" defaultValue="" />
            <p className="text-xs text-muted-foreground">MFA is mandatory for {role?.name ?? "this role"} (RBAC-008).</p>
          </div>
        )}
        {state.error && (
          <p role="alert" className="text-sm text-destructive">
            {state.error}
          </p>
        )}
        <Button type="submit" className="w-full" size="lg" disabled={pending}>
          {pending ? "Signing in…" : "Sign in"}
        </Button>
      </form>

      {ROLES_ENFORCED && <div>
        <div className="mb-2 text-xs font-medium text-muted-foreground uppercase">Demo personas</div>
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
      </div>}
    </div>
  )
}
