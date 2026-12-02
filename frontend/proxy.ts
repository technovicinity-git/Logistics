/* Gate 1 (SRS §3.2): optimistic route guard. Redirects requests without a
 * session cookie to /login and keeps portal / field personas inside their
 * own route trees. It is a UX guard, not the security boundary. */
import { NextResponse, type NextRequest } from "next/server"
import { parseSession, sessionUserClass, SESSION_COOKIE } from "@/lib/session-cookie"

export function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl
  const session = parseSession(request.cookies.get(SESSION_COOKIE)?.value)

  if (pathname.startsWith("/login")) {
    return session ? NextResponse.redirect(new URL("/", request.url)) : NextResponse.next()
  }
  if (!session) {
    const url = new URL("/login", request.url)
    if (pathname !== "/") url.searchParams.set("next", pathname)
    return NextResponse.redirect(url)
  }

  const user = sessionUserClass(session.userId)!
  if (user.account_class === "PORTAL" && !pathname.startsWith("/portal")) {
    return NextResponse.redirect(new URL("/portal", request.url))
  }
  if (user.role_id === "driver" && !pathname.startsWith("/field")) {
    return NextResponse.redirect(new URL("/field", request.url))
  }
  return NextResponse.next()
}

export const config = {
  matcher: ["/((?!api|_next/static|_next/image|favicon.ico|.*\\.(?:png|svg|jpg|ico|webmanifest)$).*)"],
}
