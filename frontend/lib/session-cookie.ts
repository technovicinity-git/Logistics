/* Cookie parsing shared by proxy.ts and the BFF. Imports only the users list
 * so the proxy bundle stays small. */
import users from "@/data/users.json"
import { canSignIn } from "./access-mode"

export const SESSION_COOKIE = "erp_session"

export interface SessionCookie {
  userId: string
  mfaAt: string | null
}

export function parseSession(raw: string | undefined): SessionCookie | null {
  if (!raw) return null
  const [userId, mfa] = raw.split(".")
  if (!userId || !users.some((u) => u.id === userId && canSignIn(u.role_id))) return null
  return { userId, mfaAt: mfa && mfa !== "0" ? new Date(Number(mfa)).toISOString() : null }
}

export function sessionUserClass(userId: string) {
  const u = users.find((x) => x.id === userId)
  return u ? { account_class: u.account_class, role_id: u.role_id } : null
}
