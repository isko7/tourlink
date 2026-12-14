import { NextResponse, type NextRequest } from "next/server";

/**
 * Fast filter: without a session cookie, redirect to /login.
 * The session itself is validated server-side on every page / action.
 */
export function proxy(request: NextRequest) {
  const hasSession = request.cookies.has("tl_session");
  const { pathname } = request.nextUrl;
  if (!hasSession && !pathname.startsWith("/login") && !pathname.startsWith("/api/")) {
    const url = request.nextUrl.clone();
    url.pathname = "/login";
    url.search = pathname !== "/" ? `?next=${encodeURIComponent(pathname)}` : "";
    return NextResponse.redirect(url);
  }
  return NextResponse.next();
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|ico)$).*)"],
};
