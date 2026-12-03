import "server-only";
import { createHash } from "node:crypto";
import { getSupabaseAdminClient } from "@/lib/supabase/admin";
import { applePushToken } from "./apple-push-token";
import { deliverVoIPPush } from "./deliver-voip-push";

type Claim = { call_id: string; device: string; lease: string };
type Outcome = "sent" | "expired" | "retry" | "skip";

async function dispatch(claim: Claim): Promise<boolean> {
    const db = getSupabaseAdminClient();
    const params = { p_call: claim.call_id, p_device: claim.device, p_lease: claim.lease };
    let outcome: Outcome = "skip";
    let digest: string | undefined;
    try {
        // Re-read the active lease, current installation, membership, block state and ringing status immediately before sending.
        const { data, error } = await db.rpc("chat_voip_ring_target", params).abortSignal(AbortSignal.timeout(3500));
        if (error) throw Error("VoIP target check failed");
        const target = data?.[0];
        if (target) {
            outcome = await deliverVoIPPush(target,claim.call_id);
            if (outcome === "expired") digest = createHash("sha256").update(target.token).digest("hex");
        }
    } catch { outcome = "retry"; }
    const { error } = await db.rpc("chat_voip_ring_finish", { ...params, p_outcome: outcome, p_expired_digest: digest })
        .abortSignal(AbortSignal.timeout(3000));
    // A worker disappearing after APNs accepts a push is at-least-once. A stable APNs/CallKit UUID deduplicates retries.
    return Boolean(error) || outcome === "retry";
}

export function startVoIPWorker() {
    const state = globalThis as typeof globalThis & { jobBridgeVoipWorker?: boolean };
    if (state.jobBridgeVoipWorker || !process.env.SUPABASE_SERVICE_ROLE_KEY ||
        !(process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL)) return;
    const environments = ["sandbox", "production"].filter(environment => {
        try { applePushToken(environment); return true; } catch { return false; }
    });
    if (!environments.length) return;
    const db = getSupabaseAdminClient();
    state.jobBridgeVoipWorker = true;
    let running = false, requested = false, lastWarning = 0;
    let retryTimer: ReturnType<typeof setTimeout> | undefined;
    const warn = () => {
        if (Date.now() - lastWarning < 60000) return;
        lastWarning = Date.now(); console.warn("JobBridge VoIP worker: delivery or database temporarily unavailable.");
    };
    const wake = async () => {
        if (running) { requested = true; return; }
        running = true;
        try {
            do {
                requested = false;
                const { data, error } = await db.rpc("chat_voip_ring_claim", { p_environments: environments })
                    .abortSignal(AbortSignal.timeout(3500));
                if (error) { warn(); break; }
                const claims = data ?? [];
                const results = await Promise.allSettled(claims.map(dispatch));
                if (results.some(result => result.status === "rejected" || result.value)) {
                    warn();
                    if (!retryTimer) {
                        retryTimer = setTimeout(() => { retryTimer = undefined; void wake(); }, 2300);
                        retryTimer.unref();
                    }
                }
                if (claims.length === 16) requested = true;
            } while (requested);
        } catch { warn(); } finally { running = false; }
    };
    // Empty private broadcasts only wake the consumer; the database authorizes every actual delivery.
    // Polling also works if a WebSocket is unavailable or a broadcast is missed.
    const interval = setInterval(() => { void wake(); }, 10000);
    interval.unref();
    void wake();
    try {
        db.channel("jobbridge-server:voip", { config: { private: true } })
            .on("broadcast", { event: "wake" }, () => { void wake(); })
            .subscribe(status => { if (status === "SUBSCRIBED") void wake(); });
    } catch { warn(); }
}
