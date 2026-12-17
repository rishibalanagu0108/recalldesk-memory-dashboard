import { dashboardAuthFailure } from "@/lib/dashboard-auth";

export const dynamic = "force-dynamic";

type RouteContext = { params: Promise<{ path: string[] }> };

async function forward(request: Request, context: RouteContext) {
  const denied = await dashboardAuthFailure(request);
  if (denied) return denied;

  const backend = process.env.RECALLDESK_BACKEND_ORIGIN;
  const token = process.env.RECALLDESK_API_TOKEN;
  if (!backend || !token) {
    return new Response("Memory service is not configured.", { status: 503 });
  }

  const local = new URL(request.url);
  const origin = request.headers.get("origin");
  const hasBody = request.method !== "GET" && request.method !== "HEAD";
  const publicHost = request.headers.get("host") ?? local.host;
  const scheme = process.env.VERCEL === "1" ? "https:" : local.protocol;
  if (hasBody && origin !== `${scheme}//${publicHost}`) {
    return new Response("Expected a same-origin request.", { status: 403 });
  }

  const { path } = await context.params;
  if (!path.every((segment) => /^[a-z0-9_-]+$/i.test(segment))) {
    return new Response("Unknown API route.", { status: 404 });
  }
  const target = new URL(backend);
  target.pathname = `/api/v1/${path.join("/")}`;
  target.search = local.search;
  const headers = new Headers({ Authorization: `Bearer ${token}` });
  const contentType = request.headers.get("content-type");
  if (contentType) headers.set("Content-Type", contentType);

  try {
    const options: RequestInit = {
      method: request.method,
      headers,
      body: hasBody ? await request.arrayBuffer() : undefined,
      redirect: "manual",
      cache: "no-store",
      signal: AbortSignal.timeout(25_000),
    };
    const upstream = await fetch(target, options);
    if ([307, 308].includes(upstream.status)) {
      // FastAPI normalizes trailing slashes with a same-route redirect.
      // Retry only the equivalent path and never forward the token elsewhere.
      const location = upstream.headers.get("location");
      const redirected = location ? new URL(location, target) : null;
      if (
        redirected?.host !== target.host ||
        redirected.search !== target.search ||
        (redirected.pathname !== `${target.pathname}/` &&
          `${redirected.pathname}/` !== target.pathname)
      ) {
        return new Response("Unexpected memory service redirect.", { status: 502 });
      }
      target.pathname = redirected.pathname;
      return relay(await fetch(target, options));
    }
    return relay(upstream);
  } catch {
    return new Response("Memory service unavailable.", { status: 502 });
  }
}

function relay(upstream: Response) {
  const headers = new Headers({ "Cache-Control": "no-store" });
  for (const name of ["content-type", "content-disposition"]) {
    const value = upstream.headers.get(name);
    if (value) headers.set(name, value);
  }
  return new Response(upstream.body, { status: upstream.status, headers });
}

export { forward as GET, forward as POST, forward as PUT, forward as PATCH, forward as DELETE };
