import "server-only";
import { connect } from "node:http2";
import { applePushToken } from "./apple-push-token";

export type VoIPTarget = { owner_id: string; device: string; token: string; environment: string; name: string; kind: string };

export function deliverVoIPPush(target: VoIPTarget, call: string): Promise<"sent" | "expired"> {
    const jwt = applePushToken(target.environment);
    const host = target.environment === "sandbox" ? "api.sandbox.push.apple.com" : "api.push.apple.com";
    return new Promise((resolve, reject) => {
        const session = connect("https://" + host);
        const timeout = setTimeout(() => { session.destroy(); reject(new Error("APNs timeout")); }, 6000);
        const finish = () => { clearTimeout(timeout); session.close(); };
        session.once("error", err => { finish(); reject(err); });
        const stream = session.request({
            ":method": "POST", ":path": "/3/device/" + target.token, authorization: "bearer " + jwt,
            "apns-id": call, "apns-topic": "me.rezan.jobbridge.voip", "apns-push-type": "voip", "apns-priority": "10",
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
