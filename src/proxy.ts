import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { createServerClient } from "@supabase/ssr";
import { Database } from "@/lib/types";
import { requireDemoEnvironment } from "@/lib/demo/environment";
import { demoAuthCookieOptions } from "@/lib/demo/auth-cookie";
import { APP_ORIGIN, canonicalAppOrigin, isLegacyAppHost } from "@/lib/app-origin";
import { getSafeInternalRedirect } from "@/lib/safe-redirect";

// Supabase's PKCE verifier is host-only. A link requested before the switch
// can finish on the original host. Never copy a verifier or a session into a URL.
function pendingLegacyAuth(request: NextRequest) {
  const { pathname, searchParams } = request.nextUrl;
  const cookies = request.cookies.getAll();
  if ((pathname === "/auth/callback" || pathname === "/auth/update-password") && searchParams.has("code")) {
    return cookies.some(({ name }) => /^sb-[a-z0-9]+-auth-token-code-verifier(?:\.\d+)?$/.test(name));
  }
  return searchParams.get("verified") === "true"
    && (pathname === "/auth/update-password" || pathname === "/onboarding" || pathname === "/guardian/access"
      || pathname === "/app-home/settings/payments" || pathname === "/app-home/profile")
    && cookies.some(({ name }) => /^sb-[a-z0-9]+-auth-token(?:\.\d+)?$/.test(name));
}

function legacyRedirect(request: NextRequest) {
  if (!isLegacyAppHost(request.headers.get("host")) || !["GET", "HEAD"].includes(request.method)) return;
  const { pathname, search } = request.nextUrl;
  // Old iOS clients, WebSockets, signed API calls and universal link
  // verification require direct responses. The old asset paths stay readable.
  if (/^\/(?:api|rtc|_next|\.well-known)(?:\/|$)/.test(pathname) || pendingLegacyAuth(request)) return;
  const target = new URL(APP_ORIGIN);
  target.pathname = pathname;
  target.search = search;
  return NextResponse.redirect(target, { status: 308, headers: {
    "Cache-Control": "private, no-store", "Referrer-Policy": "no-referrer",
  } });
}

export async function proxy(request: NextRequest) {
  // Deployment identity is checked before any account or database access.
  if (process.env.WORKFARE_DEMO_ENABLED === "true" || process.env.NEXT_PUBLIC_WORKFARE_DEMO_ENABLED === "true") {
    requireDemoEnvironment(process.env);
  }

  const production = canonicalAppOrigin(process.env.NEXT_PUBLIC_SITE_URL || process.env.APP_ORIGIN || "") === APP_ORIGIN
    && process.env.WORKFARE_DEMO_ENABLED !== "true" && process.env.NEXT_PUBLIC_WORKFARE_DEMO_ENABLED !== "true";
  if (production) {
    const redirect = legacyRedirect(request);
    if (redirect) return redirect;
  }

  let response = NextResponse.next({
    request: {
      headers: request.headers,
    },
  });

  // Public legal/cancellation access must remain independent of an auth session.
  const path = request.nextUrl.pathname;
  if (path === "/.well-known/apple-app-site-association" || path.startsWith("/legal") || path === "/membership/cancel" || path === "/membership/withdraw" || path === "/api/payments/membership/cancellation") {
    return response;
  }

  const supabase = createServerClient<Database>(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookieOptions: demoAuthCookieOptions,
      db: {
        schema: "public",
      },
      cookies: {
        getAll() {
          return request.cookies.getAll();
        },
        setAll(cookiesToSet) {
          // Keep request cookies in sync so downstream middleware/handlers see latest auth.
          cookiesToSet.forEach(({ name, value }) => {
            request.cookies.set({ name, value });
          });

          // Re-create the response once, then apply all cookie mutations.
          response = NextResponse.next({
            request: {
              headers: request.headers,
            },
          });

          cookiesToSet.forEach(({ name, value, options }) => {
            response.cookies.set({ name, value, ...options });
          });
        },
      },
    }
  );

  // IMPORTANT: Use getUser() instead of getSession() in middleware.
  // getUser() contacts the Supabase Auth server, validates the JWT, and
  // refreshes the session if the access token has expired.
  // Wrap in try/catch: stale/invalid refresh tokens should not crash the middleware.
  try {
    const { data: { user } } = await supabase.auth.getUser();
    // A user arriving via an old bookmark may need to sign in again on the
    // new host. Retain the protected page and its query through that sign-in.
    const onApp = production && request.headers.get("host") === "my.jobbridge.app";
    const meeting = /^\/app-home\/meeting\/[a-f\d]{8}-(?:[a-f\d]{4}-){3}[a-f\d]{12}\/?$/i.test(path);
    if (!user && (meeting || (onApp && (path === "/app-home" || path.startsWith("/app-home/")) && ["GET", "HEAD"].includes(request.method)))) {
      const login = new URL("/", onApp ? APP_ORIGIN : request.url);
      login.searchParams.set("authMode", "signin");
      const destination = getSafeInternalRedirect(path + request.nextUrl.search);
      if (destination) login.searchParams.set("redirectTo", destination);
      const redirect = NextResponse.redirect(login);
      redirect.headers.set("Cache-Control", "private, no-store");
      redirect.headers.set("Referrer-Policy", "no-referrer");
      for (const cookie of response.cookies.getAll()) redirect.cookies.set(cookie);
      return redirect;
    }
  } catch {
    // Invalid or missing refresh token — treat as unauthenticated.
    // The browser will get fresh tokens on next login.
  }

  return response;
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp)).*)"],
};
