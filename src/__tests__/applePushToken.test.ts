import { generateKeyPairSync, verify, type KeyObject } from "node:crypto";
import { afterEach, describe, expect, it, vi } from "vitest";
import { applePushToken } from "../lib/calls/apple-push-token";

function install(prefix: string, keyID: string) {
    const { publicKey, privateKey } = generateKeyPairSync("ec", { namedCurve: "P-256" });
    vi.stubEnv(prefix + "_KEY_ID", keyID);
    vi.stubEnv(prefix + "_PRIVATE_KEY", privateKey.export({ type: "pkcs8", format: "pem" }).toString());
    return publicKey;
}
function assertSigned(token: string, keyID: string, key: KeyObject) {
    const [header, payload, signature] = token.split(".");
    expect(JSON.parse(Buffer.from(header, "base64url").toString())).toEqual({ alg: "ES256", kid: keyID });
    expect(verify("sha256", Buffer.from(header + "." + payload), { key, dsaEncoding: "ieee-p1363" }, Buffer.from(signature, "base64url"))).toBe(true);
}
afterEach(() => vi.unstubAllEnvs());

describe("APNs credentials", () => {
    it("signs each environment with its own key and caches independently", () => {
        vi.stubEnv("JOBBRIDGE_APNS_TEAM_ID", "test-team");
        const sandbox = install("JOBBRIDGE_APNS_SANDBOX", "test-sandbox");
        const production = install("JOBBRIDGE_APNS_PRODUCTION", "test-production");
        const sandboxToken = applePushToken("sandbox"), productionToken = applePushToken("production");
        assertSigned(sandboxToken, "test-sandbox", sandbox);
        assertSigned(productionToken, "test-production", production);
        expect(applePushToken("sandbox")).toBe(sandboxToken);
        expect(applePushToken("production")).toBe(productionToken);
    });
    it("accepts a legacy pair only when neither scoped setting exists", () => {
        vi.stubEnv("JOBBRIDGE_APNS_TEAM_ID", "legacy-team");
        vi.stubEnv("JOBBRIDGE_APNS_SANDBOX_KEY_ID", "");
        vi.stubEnv("JOBBRIDGE_APNS_SANDBOX_PRIVATE_KEY", "");
        const legacy = install("JOBBRIDGE_APNS", "test-legacy");
        assertSigned(applePushToken("sandbox"), "test-legacy", legacy);
        vi.stubEnv("JOBBRIDGE_APNS_SANDBOX_KEY_ID", "test-incomplete");
        expect(() => applePushToken("sandbox")).toThrow("Missing APNs configuration");
        expect(() => applePushToken("other")).toThrow("Invalid APNs environment");
    });
});
