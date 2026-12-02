/* BFF session handling (SRS §2.3).
 *
 * DEMO ONLY: the cookie holds a persona id and an MFA timestamp. In
 * production the Next.js server stores sealed DRF access/refresh tokens in
 * this HttpOnly cookie and calls Django over the private network; browser
 * JavaScript never sees a credential in either case. */
import { cookies } from "next/headers"
import { seedDB } from "./seed"
import { parseSession, SESSION_COOKIE } from "./session-cookie"

export { SESSION_COOKIE }

export async function readSession() {
  const raw = (await cookies()).get(SESSION_COOKIE)?.value
  const s = parseSession(raw)
  if (!s) return null
  const user = seedDB.users.find((u) => u.id === s.userId)!
  return { ...s, user }
}

export async function writeSession(userId: string, mfa: boolean) {
  ;(await cookies()).set(SESSION_COOKIE, `${userId}.${mfa ? Date.now() : 0}`, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: 60 * 60 * 8,
  })
}

export async function clearSession() {
  ;(await cookies()).delete(SESSION_COOKIE)
}
