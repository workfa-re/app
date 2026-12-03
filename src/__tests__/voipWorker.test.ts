import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ rpc: vi.fn(), notify: vi.fn(), sign: vi.fn(), on: vi.fn(), subscribe: vi.fn() }));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/supabase/admin", () => ({ getSupabaseAdminClient: () => ({
    rpc: mocks.rpc, channel: () => ({ on: mocks.on }),
}) }));
vi.mock("../lib/calls/apple-push-token", () => ({ applePushToken: mocks.sign }));
vi.mock("../lib/calls/deliver-voip-push", () => ({ deliverVoIPPush: mocks.notify }));
import { startVoIPWorker } from "../lib/calls/voip-worker";

beforeEach(() => {
    vi.useFakeTimers();
    vi.stubEnv("SUPABASE_URL", "https://local.invalid");
    vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "unit-test");
    mocks.sign.mockImplementation((env: string) => { if (env !== "sandbox") throw Error(); return "signed"; });
    mocks.on.mockReturnValue({ subscribe: mocks.subscribe });
});
afterEach(() => {
    delete (globalThis as typeof globalThis & { jobBridgeVoipWorker?: boolean }).jobBridgeVoipWorker;
    vi.clearAllTimers(); vi.useRealTimers(); vi.unstubAllEnvs(); vi.resetAllMocks(); vi.restoreAllMocks();
});

describe("VoIP notification worker", () => {
    it("only sends during a current device lease, responds to broadcasts, and polls after 10 seconds", async () => {
        const job = { call_id: "call", device: "device", lease: "lease" };
        const target = { token: "test-device", environment: "sandbox" };
        const queue: typeof job[] = [];
        let ringing = false;
        mocks.rpc.mockImplementation((name: string) => {
            const data = name === "chat_voip_ring_claim" ? queue.splice(0) : name === "chat_voip_ring_target" && ringing ? [target] : [];
            return { abortSignal: () => Promise.resolve({ data, error: null }) };
        });
        mocks.notify.mockResolvedValue("sent");
        startVoIPWorker();
        startVoIPWorker();
        await vi.advanceTimersByTimeAsync(0);
        expect(mocks.rpc).toHaveBeenCalledExactlyOnceWith("chat_voip_ring_claim", { p_environments: ["sandbox"] });
        expect(mocks.on).toHaveBeenCalledTimes(1);

        queue.push(job);
        mocks.on.mock.calls[0][2]();
        await vi.advanceTimersByTimeAsync(0);
        expect(mocks.notify).not.toHaveBeenCalled();
        expect(mocks.rpc).toHaveBeenCalledWith("chat_voip_ring_finish", expect.objectContaining({ p_outcome: "skip" }));

        queue.push(job); ringing = true;
        await vi.advanceTimersByTimeAsync(10000);
        expect(mocks.notify).toHaveBeenCalledExactlyOnceWith(target, job.call_id);
        expect(mocks.rpc).toHaveBeenCalledWith("chat_voip_ring_finish", expect.objectContaining({ p_outcome: "sent", p_lease: job.lease }));
    });

    it("does not advertise a worker without signable APNs credentials", () => {
        mocks.sign.mockImplementation(() => { throw Error("not configured"); });
        startVoIPWorker();
        expect(mocks.rpc).not.toHaveBeenCalled();
        expect(mocks.on).not.toHaveBeenCalled();
    });
});
