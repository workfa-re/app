import "server-only";
import { createHash } from "node:crypto";
import { getSupabaseAdminClient } from "@/lib/supabase/admin";
import { applePushToken } from "../calls/apple-push-token";
import { sendAppleAlert, type AlertResult } from "./apple-alert";

type Claim = { target_id: string; lease_id: string };

async function dispatch(claim: Claim) {
    const db = getSupabaseAdminClient();
    const params = { p_target: claim.target_id, p_lease: claim.lease_id };
    const { data, error } = await db.rpc("chat_push_target", params).abortSignal(AbortSignal.timeout(3500));
    if (error) throw Error("Notification target unavailable");
    const target = data?.[0];
    if (!target) return;
    let result: AlertResult;
    try {
        result = await sendAppleAlert(target, claim.target_id);
    } catch { result = { outcome: "unknown" }; }
    const { error: finishError } = await db.rpc("chat_push_finish", {
        ...params, p_outcome: result.outcome, p_invalidated_at: result.invalidatedAt,
        p_expired_digest: result.outcome === "expired" ? createHash("sha256").update(target.token).digest("hex") : undefined,
    }).abortSignal(AbortSignal.timeout(3500));
    if (finishError || !["sent", "expired"].includes(result.outcome)) throw Error("Notification delivery unavailable");
}

export function startAlertWorker() {
    const state = globalThis as typeof globalThis & { jobBridgeAlertWorker?: boolean };
    if (state.jobBridgeAlertWorker || !process.env.SUPABASE_SERVICE_ROLE_KEY ||
        !(process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL)) return;
    const environments = ["sandbox", "production"].filter(environment => {
        try { applePushToken(environment); return true; } catch { return false; }
    });
    if (!environments.length) return;
    const db = getSupabaseAdminClient();
    state.jobBridgeAlertWorker = true;
    let running = false, lastWarning = 0;
    const warn = () => {
        if (Date.now() - lastWarning < 60_000) return;
        lastWarning = Date.now();
        console.warn("JobBridge notification worker: delivery or database temporarily unavailable.");
    };
    const poll = async () => {
        if (running) return;
        running = true;
        try {
            // Leases isolate concurrent deployments and replicas. Poll an indexed queue without a second realtime channel.
            let more: boolean;
            do {
                const { data, error } = await db.rpc("chat_push_claim", { p_environments: environments })
                    .abortSignal(AbortSignal.timeout(3500));
                if (error) throw error;
                const claims = data ?? [];
                const results = await Promise.allSettled(claims.map(dispatch));
                if (results.some(result => result.status === "rejected")) warn();
                more = claims.length === 8;
            } while (more);
        } catch { warn(); } finally { running = false; }
    };
    const interval = setInterval(() => { void poll(); }, 5000);
    interval.unref();
    void poll();
}
