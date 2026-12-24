const textEncoder = new TextEncoder();

export function hostedDashboard() {
  return process.env.RECALLDESK_HOSTED === "1" || process.env.VERCEL === "1";
}

export const firebaseSessionCookieName = "recalldesk_session";

export function firebaseDashboard() {
  return process.env.RECALLDESK_AUTH_MODE === "firebase";
}

export function firebaseSessionCookie(request: Request) {
  return (request.headers.get("cookie") ?? "")
    .split(";")
    .map((cookie) => cookie.trim())
    .find((cookie) => cookie.startsWith(`${firebaseSessionCookieName}=`));
}

export async function dashboardAuthFailure(request: Request) {
  if (firebaseDashboard()) {
    const cookie = firebaseSessionCookie(request);
    if (!cookie) return new Response("Sign in to RecallDesk.", { status: 401, headers: { "Cache-Control": "no-store" } });

    const backend = process.env.RECALLDESK_BACKEND_ORIGIN;
    if (backend) {
      try {
        const response = await fetch(new URL("/api/v1/me", backend), {
          headers: { Cookie: cookie },
          cache: "no-store",
          redirect: "error",
          signal: AbortSignal.timeout(10_000),
        });
        if (response.ok) return null;
        if (response.status === 401 || response.status === 403) {
          return new Response("Sign in to RecallDesk.", { status: response.status, headers: { "Cache-Control": "no-store" } });
        }
      } catch {
        // A failed verification must never admit the request.
      }
    }
    return new Response("Authentication service unavailable.", { status: 503, headers: { "Cache-Control": "no-store" } });
  }

  const credentials = process.env.RECALLDESK_DASHBOARD_CREDENTIALS;
  if (!credentials) {
    if (!hostedDashboard()) return null;
    return new Response("Dashboard access has not been configured.", {
      status: 503,
      headers: { "Cache-Control": "no-store" },
    });
  }

  const authorization = request.headers.get("authorization") ?? "";
  const match = /^basic ([^\s]+)$/i.exec(authorization);
  let supplied = "";
  if (match) {
    try {
      supplied = atob(match[1]);
    } catch {
      // Invalid base64 should receive the same challenge as missing credentials.
    }
  }
  const [actual, expected] = await Promise.all(
    [supplied, credentials].map((value) =>
      crypto.subtle.digest("SHA-256", textEncoder.encode(value)),
    ),
  );
  const actualBytes = new Uint8Array(actual);
  const expectedBytes = new Uint8Array(expected);
  const mismatch = actualBytes.reduce(
    (result, byte, index) => result | (byte ^ expectedBytes[index]),
    0,
  );
  if (mismatch === 0) return null;

  return new Response("Sign in to RecallDesk.", {
    status: 401,
    headers: {
      "WWW-Authenticate": 'Basic realm="RecallDesk"',
      "Cache-Control": "no-store",
    },
  });
}
