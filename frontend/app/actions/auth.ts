"use server"

import { redirect } from "next/navigation"
import { seedDB } from "@/lib/seed"
import { homeFor, roleById } from "@/lib/rbac"
import { clearSession, readSession, writeSession } from "@/lib/session.server"
import { canSignIn } from "@/lib/access-mode"
import { loginSchema, otp as otpSchema } from "@/lib/validation"

export interface LoginState {
  error: string | null
  needsMfa: boolean
  email: string
}

/** Server Action login (BFF). Demo: any password is accepted; MFA code is 123456. */
export async function login(_prev: LoginState, form: FormData): Promise<LoginState> {
  // Same Zod schema as the form: never trust the client's validation alone.
  const parsed = loginSchema.safeParse({ email: String(form.get("email") ?? ""), password: String(form.get("password") ?? ""), otp: String(form.get("otp") ?? "") })
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Check the form.", needsMfa: false, email: String(form.get("email") ?? "") }
  const email = parsed.data.email.toLowerCase()
  const { password, otp } = parsed.data
  const user = seedDB.users.find((u) => u.email.toLowerCase() === email)

  if (!user || password.length < 1) {
    return { error: "Invalid email or password.", needsMfa: false, email }
  }
  if (!canSignIn(user.role_id)) {
    return { error: "Only the Super Admin can sign in to this demo. Roles will be enforced by the backend.", needsMfa: false, email }
  }
  const role = roleById(user.role_id)
  if (role?.mfa_required) {
    if (!otp) return { error: null, needsMfa: true, email }
    if (otp !== "123456") return { error: "Invalid authenticator code.", needsMfa: true, email }
  }
  await writeSession(user.id, !!role?.mfa_required)
  redirect(homeFor(user.role_id))
}

export async function logout() {
  await clearSession()
  redirect("/login")
}

/** Demo convenience: switch persona without retyping credentials. */
export async function switchPersona(userId: string) {
  const current = await readSession()
  if (!current) redirect("/login")
  const user = seedDB.users.find((u) => u.id === userId)
  if (!user || !canSignIn(user.role_id)) return
  await writeSession(user.id, !!roleById(user.role_id)?.mfa_required)
  redirect(homeFor(user.role_id))
}

/** RBAC-008 step-up: re-verify MFA within 5 minutes before high-risk approvals. */
export async function stepUpMfa(code: string): Promise<{ ok: boolean; verifiedAt?: string; error?: string }> {
  const s = await readSession()
  if (!s) return { ok: false, error: "Session expired." }
  const parsed = otpSchema.safeParse(code)
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message }
  if (parsed.data !== "123456") return { ok: false, error: "Invalid authenticator code." }
  await writeSession(s.userId, true)
  return { ok: true, verifiedAt: new Date().toISOString() }
}
