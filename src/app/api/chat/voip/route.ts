import { createHash, timingSafeEqual } from "node:crypto";
import { applePushToken } from "@/lib/calls/apple-push-token";
import { connect } from "node:http2";
import { getSupabaseAdminClient } from "@/lib/supabase/admin";

export const runtime = "nodejs";
const uuid = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;
const digest = (value: string) => createHash("sha256").update(value).digest();
type Target = { owner_id: string; device: string; token: string; environment: string; name: string; kind: string };

function deliver(target: Target, call: string, jwt: string): Promise<"sent" | "expired"> {
    const host = target.environment === "sandbox" ? "api.sandbox.push.apple.com" : "api.push.apple.com";
    return new Promise((resolve, reject) => {
        const session = connect("https://" + host);
        const timeout = setTimeout(() => { session.destroy(); reject(new Error("APNs timeout")); }, 6000);
        const finish = () => { clearTimeout(timeout); session.close(); };
        session.once("error", err => { finish(); reject(err); });
        const stream = session.request({
            ":method": "POST", ":path": "/3/device/" + target.token, authorization: "bearer " + jwt,
            "apns-topic": "me.rezan.jobbridge.voip", "apns-push-type": "voip", "apns-priority": "10",
            "apns-expiration": "0", "apns-collapse-id": call
        });
        let status: number | undefined;
        let reply = "";
        stream.on("response", headers => { status = headers[":status"]; });
        stream.setEncoding("utf8").on("data", chunk => { reply += chunk; });
        stream.once("error", err => { finish(); reject(err); });
        stream.once("end", () => {
            finish();
            if (status === 200) resolve("sent");
            else if (status === 410 || (status === 400 && reply.includes('"BadDeviceToken"'))) resolve("expired");
            else reject(new Error("APNs delivery failed"));
        });
        stream.end(JSON.stringify({ aps: {}, call, recipient: target.owner_id, name: target.name.slice(0, 100), kind: target.kind }));
    });
}

export async function POST(request: Request) {
    const secret = process.env.JOBBRIDGE_VOIP_DISPATCH_SECRET;
    if (!secret || secret.length < 32 || !timingSafeEqual(digest(request.headers.get("authorization") || ""), digest("Bearer " + secret))) {
        return new Response(null, { status: 403 });
    }
    const input = await request.json().catch(() => null);
    if (typeof input?.call !== "string" || !uuid.test(input.call)) return new Response(null, { status: 400 });
    try {
        const admin = getSupabaseAdminClient();
        const { data, error } = await admin.rpc("chat_voip_dispatch_targets", { p_call: input.call });
        if (error) throw error;
        if (!data?.length) return new Response(null, { status: 204 });
        await Promise.all((data as Target[]).map(async target => {
            if (await deliver(target, input.call, applePushToken(target.environment)) === "expired") {
                const { error } = await admin.rpc("chat_voip_drop_token", {
                    p_owner: target.owner_id, p_device: target.device, p_token: target.token
                });
                if (error) throw error;
            }
        }));
        return new Response(null, { status: 204 });
    } catch { return new Response(null, { status: 503 }); }
}
