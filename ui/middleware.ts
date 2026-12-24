import { NextResponse, type NextRequest } from "next/server";
import { dashboardAuthFailure, firebaseDashboard, hostedDashboard } from "@/lib/dashboard-auth";

export async function middleware(request: NextRequest) {
  const path = request.nextUrl.pathname;
  const firebase = firebaseDashboard();
  const publicFirebasePath = firebase && (
    path.startsWith("/backend/api/v1/") ||
    ["/sign-in", "/sign-up", "/reset-password", "/verify-email"].includes(path)
  );
  if (!publicFirebasePath) {
    const denied = await dashboardAuthFailure(request);
    if (denied) return denied;
  }
  const response = NextResponse.next();
  if (hostedDashboard() || firebase) response.headers.set("Cache-Control", "private, no-store");
  return response;
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico).*)"],
};
