import { sign } from "node:crypto";

type Credential = { token: string; created: number; keyID: string; team: string };
const cache = new Map<string, Credential>();
const part = (data: object) => Buffer.from(JSON.stringify(data)).toString("base64url");

export function applePushToken(environment: string): string {
    if (environment !== "sandbox" && environment !== "production") throw new Error("Invalid APNs environment");
    const prefix = "JOBBRIDGE_APNS_" + environment.toUpperCase();
    let keyID = process.env[prefix + "_KEY_ID"];
    let key = process.env[prefix + "_PRIVATE_KEY"];
    // Existing dual-environment keys remain usable. Never mix one half of a scoped pair with another key.
    if (!keyID && !key) {
        keyID = process.env.JOBBRIDGE_APNS_KEY_ID;
        key = process.env.JOBBRIDGE_APNS_PRIVATE_KEY;
    }
    const team = process.env.JOBBRIDGE_APNS_TEAM_ID;
    if (!key || !keyID || !team) throw new Error("Missing APNs configuration");
    const now = Math.floor(Date.now() / 1000);
    const cached = cache.get(environment);
    if (cached && cached.keyID === keyID && cached.team === team && now - cached.created < 45 * 60) return cached.token;
    const body = part({ alg: "ES256", kid: keyID }) + "." + part({ iss: team, iat: now });
    const signature = sign("sha256", Buffer.from(body), { key: key.replace(/\\n/g, "\n"), dsaEncoding: "ieee-p1363" });
    const token = body + "." + signature.toString("base64url");
    cache.set(environment, { token, created: now, keyID, team });
    return token;
}
