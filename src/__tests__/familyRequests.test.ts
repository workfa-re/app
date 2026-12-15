import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { familyBudget, tutoringOfferHref, type FamilyItem } from "@/lib/guardian/family-requests";
import { codeLetter, receiptLetter, requestLetter } from "@/lib/guardian/family-mail";
import { familyRequests } from "@/app/guardian/access/requests";
import { youthLocation } from "@/lib/youth-street";

const m = vi.hoisted(() => ({ user: vi.fn(), rpc: vi.fn(), send: vi.fn() }));
vi.mock("@/lib/supabaseServer", () => ({ supabaseServer: async () => ({ auth: { getUser: m.user } }) }));
vi.mock("@/lib/supabase/admin", () => ({ getSupabaseAdminClient: () => ({ rpc: m.rpc }) }));
vi.mock("@/lib/guardian/permission-mail.server", () => ({ sendFamilyRequest: m.send }));
vi.mock("@/lib/app-return-origin.server", () => ({ appReturnOrigin: async () => "https://my.jobbridge.app" }));
const owner = "7bac9ed7-04b4-4a47-a05c-f97fb10a605a";
const link = "a5806be0-74ee-4882-9fb0-d943d3aeb732";
const mail = "adult@example.invalid";
const request: FamilyItem = {
    id: "531d01eb-5c53-43a8-998e-e14dd81e151b", status: "pending", subject: "math", year: 9, cents: 1650,
    created: "2026-12-15T12:10:00+00:00", expires: "2026-12-22T12:10:00+00:00", decided: null, resend: true,
};
const create = { action: "create", subject: "math", year: 9, cents: 1650 } as const;

describe("family permission boundary", () => {
    beforeEach(() => {
        vi.resetAllMocks();
        m.user.mockResolvedValue({ data: { user: { id: owner, email_confirmed_at: request.created } } });
        m.rpc.mockResolvedValue({ data: { items: [request], changed: request.id, child: true, recipient: mail } });
        m.send.mockResolvedValue(undefined);
    });
    afterEach(() => vi.unstubAllEnvs());

    it("blocks account changes, unsupported subjects, arbitrary mail recipients and private operations", async () => {
        await familyRequests(link, link, create);
        for (const extra of [{ subject: "__proto__" }, { year: 15 }, { cents: 0.1 }, { email: mail }, { action: "mailed" }]) {
            expect(await familyRequests(owner, link, { ...create, ...extra } as typeof create)).toHaveProperty("error");
        }
        expect(m.rpc).not.toHaveBeenCalled();
        expect(m.send).not.toHaveBeenCalled();
    });

    it("sends a login link after commit, strips the verified mailbox and acknowledges once", async () => {
        const result = await familyRequests(owner, link, create);
        expect(result).toMatchObject({ items: [{ resend: false }] });
        expect(m.rpc).toHaveBeenNthCalledWith(1, "guardian_family_requests", { p_actor: owner, p_link: link, p_action: "create",
            p_input: { subject: "math", year: 9, cents: 1650 } });
        expect(m.rpc).toHaveBeenNthCalledWith(2, "guardian_family_requests", expect.objectContaining({ p_action: "mailed" }));
        expect(m.send).toHaveBeenCalledWith(mail, expect.objectContaining({ id: request.id }), "https://my.jobbridge.app/guardian/access");
        expect(JSON.stringify(result)).not.toContain(mail);
    });
    it("separates a delivery failure from a failed decision and does not replay the operation", async () => {
        m.send.mockRejectedValue(new Error("not for the client"));
        const result = await familyRequests(owner, link, create);
        expect(result).toMatchObject({ items: [{ resend: true }], notice: expect.stringContaining("gespeichert") });
        expect(m.rpc).toHaveBeenCalledTimes(1);
        expect(JSON.stringify(result)).not.toMatch(/adult@|not for the client/);
    });
    it("never sends mail on a read, even when the response is malformed", async () => {
        const result = await familyRequests(owner, link, { action: "list" });
        expect(JSON.stringify(result)).not.toContain(mail);
        expect(m.send).not.toHaveBeenCalled();
    });
    it("keeps a request out of the public job until the adult opens an eligible account", () => {
        const url = new URL(tutoringOfferHref(request.id, false), "https://my.jobbridge.app");
        expect(url.pathname).toBe("/onboarding");
        expect(url.searchParams.get("purpose")).toBe("provider");
        expect(url.searchParams.get("redirectTo")).toBe(tutoringOfferHref(request.id, true));
        expect(url.href).not.toMatch(/math|1650/);
    });
    it("parses cents without rounding, guessing or accepting exponent notation", () => {
        for (const value of ["16.5", "16,50", " 16,50 "]) expect(familyBudget(value)).toBe(1650);
        for (const value of ["", "0", "-1", "1.005", "1e2", "1000,01", "1.000,00"]) expect(familyBudget(value)).toBeNull();
    });
});

describe("family communication", () => {
    it("reuses the approved mail design, escapes names and keeps the private fragment intact", () => {
        const receipt = "https://my.jobbridge.app/guardian/permission#receipt=private";
        const familyUrl = "https://my.jobbridge.app/guardian/access";
        const linked = receiptLetter(receipt, { childName: "<img onerror=alert()>", familyUrl });
        expect(linked.html).toContain("&lt;img onerror=alert()&gt;");
        expect(linked.html).not.toContain("<img onerror");
        expect(linked.html).toContain(`href="${receipt}"`);
        const notice = requestLetter(request, familyUrl);
        expect(notice.html).toContain("16,50");
        expect(notice.html).not.toContain(request.id);
        expect(notice.html).toContain(`href="${familyUrl}"`);
        expect(codeLetter("00123456").html).toContain(">00123456</td>");
        for (const letter of [linked, notice, receiptLetter(receipt), codeLetter("00123456")]) {
            expect(letter.html).toContain("/brand/email/v1/glass-dark.png");
            expect(letter.html).toContain("Dein JobBridge-Team");
            expect(letter.html).not.toMatch(/\{\{|<script|<form|<button|workfa\.re/i);
            expect(letter.text).not.toContain("<a href");
        }
        expect(() => receiptLetter("javascript:void(0)")).toThrow("invalid_link");
    });
    it("supports both active cities and does not infer a different city", async () => {
        expect(await youthLocation("Rheinbach", "Hauptstrasse")).toMatchObject({ p_street: "Hauptstraße", p_zip: "53359" });
        expect(await youthLocation("Bonn", "Poppelsdorfer Allee")).toMatchObject({ p_zip: null });
        expect(await youthLocation("Rheinbach", "Poppelsdorfer Allee")).toBeNull();
        expect(await youthLocation("Anderer Ort", "Hauptstraße")).toBeNull();
    });
});
