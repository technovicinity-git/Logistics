/* BFF mirror of GET /api/v1/auth/me/effective-permissions/ (RBAC-013).
 * Used only to render permitted menus, tabs and buttons. */
import { buildManifest } from "@/lib/rbac"
import { readSession } from "@/lib/session.server"

export async function GET() {
  const s = await readSession()
  if (!s) {
    return Response.json(
      { type: "https://api.logistics-erp.local/problems/unauthenticated", title: "Authentication required", status: 401, detail: "No valid session.", instance: "/api/auth/me/effective-permissions" },
      { status: 401, headers: { "Content-Type": "application/problem+json" } },
    )
  }
  return Response.json(buildManifest(s.user, s.mfaAt), { headers: { "Cache-Control": "no-store" } })
}
