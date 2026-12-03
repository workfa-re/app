import "server-only";
import { connect, constants, type ClientHttp2Session } from "node:http2";
import { applePushToken } from "../calls/apple-push-token";
import type { Json } from "../types/supabase";

export type AlertResult = { outcome: "sent" | "retry" | "expired" | "failed" | "unknown"; invalidatedAt?: string };
type Target = { token: string; environment: string; payload: Json };
const sessions = new Map<string, ClientHttp2Session>();

function sessionFor(environment: string): ClientHttp2Session {
    const current = sessions.get(environment);
    if (current && !current.closed && !current.destroyed) return current;
    const origin = environment === "sandbox" ? "https://api.sandbox.push.apple.com" : "https://api.push.apple.com";
    const session = connect(origin);
    const forget = () => { if (sessions.get(environment) === session) sessions.delete(environment); };
    session.on("error", forget);
    session.on("close", forget);
    session.on("goaway", () => { forget(); session.close(); });
    session.setTimeout(60_000, () => session.close());
    sessions.set(environment, session);
    return session;
}

export async function sendAppleAlert(target: Target, targetID: string): Promise<AlertResult> {
    const payload = target.payload;
    if (!payload || typeof payload !== "object" || Array.isArray(payload) || typeof payload.notification_id !== "string") {
        return { outcome: "failed" };
    }
    const collapseID = payload.notification_id;
    const token = applePushToken(target.environment);
    const session = sessionFor(target.environment);
    return new Promise(resolve => {
        const stream = session.request({
            ":method": "POST", ":path": "/3/device/" + target.token,
            authorization: "bearer " + token, "apns-topic": "me.rezan.jobbridge",
            "apns-push-type": "alert", "apns-priority": "10", "apns-id": targetID,
            "apns-collapse-id": collapseID, "apns-expiration": String(Math.floor(Date.now() / 1000) + 300),
        });
        let status: number | undefined;
        let reply = "";
        const timeout = setTimeout(() => {
            resolve({ outcome: "unknown" });
            stream.close(constants.NGHTTP2_CANCEL);
        }, 6000);
        const finish = (result: AlertResult) => { clearTimeout(timeout); resolve(result); };
        stream.on("response", headers => { status = headers[":status"]; });
        stream.setEncoding("utf8").on("data", chunk => { if (reply.length < 2048) reply += chunk; });
        stream.once("error", () => finish({ outcome: "unknown" }));
        stream.once("end", () => {
            if (status === 200) return finish({ outcome: "sent" });
            if (status === 429 || (status && status >= 500)) return finish({ outcome: "retry" });
            if (status === 410) {
                try {
                    const { timestamp } = JSON.parse(reply);
                    if (Number.isSafeInteger(timestamp) && timestamp > 0) {
                        return finish({ outcome: "expired", invalidatedAt: new Date(timestamp).toISOString() });
                    }
                } catch { /* Without Apple's invalidation time, keep the current registration. */ }
            }
            finish({ outcome: status ? "failed" : "unknown" });
        });
        stream.once("close", () => finish({ outcome: "unknown" }));
        stream.end(JSON.stringify(payload));
    });
}
