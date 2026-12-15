import { NextRequest } from "next/server";
import { beforeEach, afterEach, describe, expect, it, vi } from "vitest";
import { proxy } from "@/proxy";
import { APP_ORIGIN, canonicalAppOrigin } from "@/lib/app-origin";
import { invitationLink } from "@/components/guardian/guardian-client";

const auth = vi.hoisted(() => ({ getUser: vi.fn() }));
vi.mock("server-only", () => ({}));
vi.mock("@supabase/ssr", () => ({ createServerClient: () => ({ auth }) }));

function request(path: string, host = "app.workfa.re", method = "GET", cookie = "") {
  return new NextRequest("http://localhost:3000" + path, {
    method, headers: { host, "x-forwarded-host": "untrusted.example", cookie },
  });
}
beforeEach(() => {
  vi.stubEnv("NEXT_PUBLIC_SITE_URL", APP_ORIGIN);
  vi.stubEnv("WORKFARE_DEMO_ENABLED", "false");
  vi.stubEnv("NEXT_PUBLIC_WORKFARE_DEMO_ENABLED", "false");
  auth.getUser.mockReset().mockResolvedValue({ data: { user: null } });
});
afterEach(() => vi.unstubAllEnvs());

describe("JobBridge domain transition", () => {
  it.each(["app.workfa.re", "app.jobbridge.app", "APP.WORKFA.RE:443"])("redirects %s once before auth", async host => {
    for (const path of ["/", "/onboarding?authMode=signup", "/guardian/permission", "/guardian/access?token=a%2Bb%3D&x=1&x=2",
      "/auth/callback?code=fixture&next=%2Fauth%2Fupdate-password", "/app-home/meeting/01234567-1234-1234-1234-123456789012",
      "/membership/cancel", "/legal/datenschutz", "/brand/email/v1/Geist-Latin.woff2"]) {
      const r = await proxy(request(path, host));
      expect(r.status).toBe(308);
      expect(r.headers.get("location")).toBe(APP_ORIGIN + path);
      expect(r.headers.get("cache-control")).toContain("no-store");
      expect(r.headers.get("referrer-policy")).toBe("no-referrer");
    }
    expect(auth.getUser).not.toHaveBeenCalled();
  });
  it("uses a fixed host even for a path that looks like an absolute URL", async () => {
    const r = await proxy(request("//untrusted.example/other?next=https://untrusted.example", "app.workfa.re", "HEAD"));
    expect(new URL(r.headers.get("location")!).origin).toBe(APP_ORIGIN);
  });
  it.each(["my.jobbridge.app", "app.workfa.re.example", "app.workfa.re, evil.example", "preview.example"])("never switches %s", async host => {
    expect((await proxy(request("/legal/impressum", host))).headers.get("location")).toBeNull();
  });
  it("keeps local and preview installs isolated", async () => {
    vi.stubEnv("NEXT_PUBLIC_SITE_URL", "https://preview.example");
    expect((await proxy(request("/"))).headers.get("location")).toBeNull();
    for (const url of ["https://preview.example", "http://localhost:3001", "https://app.workfa.re.example"]) {
      expect(canonicalAppOrigin(url)).toBe(url);
    }
  });
  it.each(["/api/jobs/photos/abc", "/api/profile/avatar/test.jpg", "/api/payments/recipient/hosted/refresh",
    "/rtc/validate", "/.well-known/apple-app-site-association", "/_next/static/site.js"])("serves %s directly", async path => {
    expect((await proxy(request(path))).headers.get("location")).toBeNull();
  });
  it.each(["/api/payments/orders/webhook", "/api/chat/meetings", "/auth/logout", "/guardian/access"])("does not replay POST %s on a different host", async path => {
    expect((await proxy(request(path, "app.workfa.re", "POST"))).headers.get("location")).toBeNull();
  });
  it("finishes an old PKCE flow where its verifier and session are stored", async () => {
    const original = (path: string, cookie: string) => proxy(request(path, "app.workfa.re", "GET", cookie));
    const verifier = "sb-project-auth-token-code-verifier=private";
    const session = "sb-project-auth-token.0=private";
    expect((await original("/auth/callback?code=test", verifier)).headers.get("location")).toBeNull();
    expect((await original("/auth/update-password?verified=true", session)).headers.get("location")).toBeNull();
    expect((await original("/auth/update-password?verified=true", "")).status).toBe(308);
    expect((await original("/", session)).headers.get("location")).toBe(APP_ORIGIN + "/");
  });
  it("preserves the full internal return path when a new login is necessary", async () => {
    const path = "/app-home/settings/payments?setup=success&returnTo=%2Fapp-home%2Fjobs";
    const r = await proxy(request(path, "my.jobbridge.app"));
    const target = new URL(r.headers.get("location")!);
    expect(target.origin).toBe(APP_ORIGIN);
    expect(target.searchParams.get("authMode")).toBe("signin");
    expect(target.searchParams.get("redirectTo")).toBe(path);
    auth.getUser.mockResolvedValueOnce({ data: { user: { id: "fixture" } } });
    expect((await proxy(request(path, "my.jobbridge.app"))).headers.get("location")).toBeNull();
  });
  it.each(["https://app.workfa.re", "https://app.jobbridge.app", APP_ORIGIN])("creates new links for %s", origin => {
    expect(canonicalAppOrigin(origin + "/")).toBe(APP_ORIGIN);
    expect(invitationLink(origin, "private+token")).toBe(APP_ORIGIN + "/guardian/access?token=private%2Btoken");
  });
});
