import { EventEmitter } from "node:events";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ connect: vi.fn(), sign: vi.fn(() => "unit-test-jwt") }));
vi.mock("server-only", () => ({}));
vi.mock("node:http2", () => ({ connect: mocks.connect, constants: { NGHTTP2_CANCEL: 8 } }));
vi.mock("../lib/calls/apple-push-token", () => ({ applePushToken: mocks.sign }));
import { sendAppleAlert } from "../lib/notifications/apple-alert";

const payload = { aps: { alert: { title: "JobBridge", body: "Du hast eine neue Nachricht." } }, notification_id: "n1", recipient: "recipient" };
let stream: EventEmitter & { setEncoding: ReturnType<typeof vi.fn>; end: ReturnType<typeof vi.fn>; close: ReturnType<typeof vi.fn> };
let session: EventEmitter & { request: ReturnType<typeof vi.fn>; setTimeout: ReturnType<typeof vi.fn>; close: ReturnType<typeof vi.fn> };

beforeEach(() => {
    session?.emit("close");
    vi.clearAllMocks();
    stream = Object.assign(new EventEmitter(), { setEncoding: vi.fn().mockReturnThis(), end: vi.fn(), close: vi.fn() });
    session = Object.assign(new EventEmitter(), { request: vi.fn(() => stream), setTimeout: vi.fn(), close: vi.fn() });
    mocks.connect.mockReturnValue(session);
});

describe("normal Apple notification delivery", () => {
    function send(environment = "sandbox") {
        return sendAppleAlert({ environment, token: "fake-token", payload }, "target-id");
    }
    it("uses the registered environment, normal bundle ID, stable identifiers and DB-filtered payload", async () => {
        const result = send();
        expect(mocks.connect).toHaveBeenCalledWith("https://api.sandbox.push.apple.com");
        expect(mocks.sign).toHaveBeenCalledWith("sandbox");
        expect(session.request).toHaveBeenCalledWith(expect.objectContaining({
            "apns-topic": "me.rezan.jobbridge", "apns-push-type": "alert", "apns-id": "target-id",
            "apns-collapse-id": "n1", ":path": "/3/device/fake-token",
        }));
        expect(stream.end).toHaveBeenCalledWith(JSON.stringify(payload));
        stream.emit("response", { ":status": 200 });
        stream.emit("end");
        expect(await result).toEqual({ outcome: "sent" });
    });
    it.each([[429, "retry"], [503, "retry"], [403, "failed"], [400, "failed"]])("classifies APNs status %i", async (code, outcome) => {
        const result = send("production");
        expect(mocks.connect).toHaveBeenCalledWith("https://api.push.apple.com");
        stream.emit("response", { ":status": code });
        stream.emit("end");
        expect(await result).toEqual({ outcome });
    });
    it("requires Apple's invalidation timestamp before reporting a token expired", async () => {
        const result = send();
        stream.emit("response", { ":status": 410 });
        stream.emit("data", JSON.stringify({ timestamp: 1_800_000_000_000 }));
        stream.emit("end");
        expect(await result).toEqual({ outcome: "expired", invalidatedAt: "2027-01-15T08:00:00.000Z" });
    });
    it("does not resend after the connection closes without a response", async () => {
        const result = send();
        stream.emit("close");
        expect(await result).toEqual({ outcome: "unknown" });
        expect(session.request).toHaveBeenCalledTimes(1);
    });
});
