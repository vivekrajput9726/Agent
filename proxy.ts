import { NextResponse, type NextRequest } from "next/server";

/**
 * Optimistic check only: no session cookie -> login page. Every page and server action verifies
 * the signed cookie itself (lib/server/auth.ts). Also sets security headers.
 */
export function proxy(request: NextRequest) {
  const needsAuth = !!process.env.DASHBOARD_PASSWORD;
  const { pathname } = request.nextUrl;
  if (needsAuth && pathname !== "/login" && !request.cookies.get("ja_session")) {
    return NextResponse.redirect(new URL("/login", request.url));
  }
  const res = NextResponse.next();
  res.headers.set("X-Frame-Options", "DENY");
  res.headers.set("X-Content-Type-Options", "nosniff");
  res.headers.set("Referrer-Policy", "no-referrer");
  res.headers.set("Permissions-Policy", "camera=(), microphone=(), geolocation=()");
  return res;
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico).*)"],
};
