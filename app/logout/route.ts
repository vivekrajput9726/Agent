import { NextResponse } from "next/server";
import { logout } from "@/lib/server/auth";

export async function POST(request: Request) {
  await logout();
  return NextResponse.redirect(new URL("/login", request.url), 303);
}
