import { NextResponse, type NextRequest } from "next/server";
import { dashboardAuthFailure, firebaseDashboard, hostedDashboard } from "@/lib/dashboard-auth";

export async function middleware(request: NextRequest) {
  const path = request.nextUrl.pathname;
  const firebase = firebaseDashboard();
  const publicOrigin = process.env.RECALLDESK_DASHBOARD_ORIGIN || `${process.env.VERCEL === "1" ? "https:" : request.nextUrl.protocol}//${request.headers.get("host") || request.nextUrl.host}`;
  const publicFirebasePath = firebase && (
    path === "/logo.svg" || path.startsWith("/backend/api/v1/") ||
    ["/sign-in", "/sign-up", "/reset-password", "/verify-email"].includes(path)
  );
  if (!publicFirebasePath) {
    const denied = await dashboardAuthFailure(request);
    if (denied) {
      if (firebase && [401, 403].includes(denied.status) && request.headers.get("accept")?.includes("text/html")) {
        const redirect = NextResponse.redirect(new URL("/sign-in", publicOrigin));
        redirect.headers.set("Cache-Control", "private, no-store");
        return redirect;
      }
      return denied;
    }
  }
  if (!firebase && ["/sign-in", "/sign-up", "/reset-password", "/verify-email"].includes(path)) {
    return NextResponse.redirect(new URL("/", publicOrigin));
  }
  const response = NextResponse.next();
  if (hostedDashboard() || firebase) response.headers.set("Cache-Control", "private, no-store");
  return response;
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico).*)"],
};
