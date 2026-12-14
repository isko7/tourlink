import { NextResponse, type NextRequest } from "next/server";

/**
 * Filtre rapide : sans cookie de session, redirection vers /login.
 * La validité réelle de la session est vérifiée côté serveur à chaque page / action.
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
