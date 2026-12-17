import { NextResponse, type NextRequest } from "next/server";
import { dashboardAuthFailure, hostedDashboard } from "@/lib/dashboard-auth";

export async function middleware(request: NextRequest) {
  const denied = await dashboardAuthFailure(request);
  if (denied) return denied;
  const response = NextResponse.next();
  if (hostedDashboard()) response.headers.set("Cache-Control", "private, no-store");
  return response;
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico).*)"],
};
