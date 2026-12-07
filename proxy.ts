import { NextResponse, type NextRequest } from "next/server";

/**
 * Optimistic check only: no session cookie -> login page. Every page and server action verifies
 * the signed cookie itself (lib/server/auth.ts). Also sets security headers.
 */
const CSP = [
  "default-src 'self'",
  // Next.js injects inline bootstrap scripts; dev mode also needs eval for fast refresh.
  `script-src 'self' 'unsafe-inline'${process.env.NODE_ENV === "production" ? "" : " 'unsafe-eval'"}`,
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "font-src 'self'",
  "connect-src 'self'",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
].join("; ");

export function proxy(request: NextRequest) {
  const needsAuth = !!process.env.DASHBOARD_PASSWORD;
  const { pathname } = request.nextUrl;
  if (needsAuth && pathname !== "/login" && !request.cookies.get("ja_session")) {
    if (pathname.startsWith("/api/")) return new NextResponse("Unauthorized", { status: 401 });
    return NextResponse.redirect(new URL("/login", request.url));
  }
  const res = NextResponse.next();
  // Files (PDF resumes, screenshots) are viewed directly; Chrome's PDF viewer breaks under object-src 'none'.
  if (!pathname.startsWith("/api/files/")) res.headers.set("Content-Security-Policy", CSP);
  if (process.env.NODE_ENV === "production") res.headers.set("Strict-Transport-Security", "max-age=31536000");
  res.headers.set("X-Frame-Options", "DENY");
  res.headers.set("X-Content-Type-Options", "nosniff");
  res.headers.set("Referrer-Policy", "no-referrer");
  res.headers.set("Permissions-Policy", "camera=(), microphone=(), geolocation=()");
  return res;
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico).*)"],
};
