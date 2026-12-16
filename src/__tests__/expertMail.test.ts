import { describe, expect, it, vi } from "vitest";
import { expertLetter, type ExpertMessage } from "@/lib/expert-mail";
import { sendExpertMail } from "@/lib/expert-worker";

const { rpc, deliver } = vi.hoisted(() => ({ rpc: vi.fn(), deliver: vi.fn() }));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/supabase/admin", () => ({ getSupabaseAdminClient: () => ({ rpc }) }));
vi.mock("@/lib/guardian/permission-mail.server", () => ({ guardianMailConfigured: () => true, deliver }));

const mail: ExpertMessage = {
    id: "job",
    lease: "lease",
    email: "account@example.test",
    event: "approved",
    subjects: ["math"],
    level: 9,
    until: "2027-07-12",
    at: "2026-12-19T15:00:00Z",
};

describe("Expert notifications", () => {
    it("renders decisions with exact subject, scope and end date", () => {
        const letter = expertLetter(mail);
        for (const channel of [letter.html, letter.text]) {
            expect(channel).toContain("Mathematik bis Klasse 9");
            expect(channel).toContain("12. Juli 2027");
            expect(channel).toContain("JobBridge");
            expect(channel).toContain("https://my.jobbridge.app/?authMode=signin");
            expect(channel).not.toMatch(/app\.(?:jobbridge\.app|workfa\.re)/);
            expect(channel).toContain("redirectTo=%2Fapp-home%2Fprofile%2Fexperts");
            expect(channel).not.toContain(mail.email);
        }
        expect(letter.messageId).toBe(expertLetter(mail).messageId);
    });
    it("shows only the public reply, escapes markup and distinguishes questions from refusals", () => {
        for (const [event, title] of [
            ["needs_info", "Unsere Frage"],
            ["rejected", "Grund für die Ablehnung"],
            ["approved", "Nachricht vom JobBridge-Team"],
        ]) {
            const letter = expertLetter({ ...mail, event, feedback: "Hallo <Team> & danke!" });
            expect(letter.html).toContain(title);
            expect(letter.html).toContain("Hallo &lt;Team&gt; &amp; danke!");
            expect(letter.text).toContain("Hallo <Team> & danke!");
            expect(letter.html.includes("cid:award@jobbridge.team")).toBe(event === "approved");
        }
        expect(expertLetter(mail, true).subject).toMatch(/^\[Test\]/);
    });
    it("uses Berlin time and never includes a transferable room URL", () => {
        for (const event of ["schedule", "confirm", "changed", "reminder"]) {
            const letter = expertLetter({ ...mail, event });
            expect(letter.text).toContain("16:00 Uhr (Berlin)");
            expect(letter.html).toContain("verschieben oder absagen");
            expect(letter.html).not.toContain("/meeting/");
        }
        for (const event of [
            "submitted",
            "requested",
            "cancel_meeting",
            "missed",
            "needs_info",
            "rejected",
            "reschedule",
            "propose",
            "withdraw",
            "reopen",
        ]) {
            expect(expertLetter({ ...mail, event }).text).toContain("Mathematik");
        }
        expect(expertLetter({ ...mail, event: "submitted", subjects: ["math", "english"] }).text).toContain(
            "Mathematik und Englisch",
        );
        expect(() => expertLetter({ ...mail, subjects: ["<img>" as never] })).toThrow();
    });
    it("sends a claimed message, acknowledges success and leaves failed delivery for retry", async () => {
        const warning = vi.spyOn(console, "warn").mockImplementation(() => {});
        rpc.mockResolvedValueOnce({ data: mail })
            .mockResolvedValueOnce({ data: true })
            .mockResolvedValueOnce({ data: { ...mail, id: "second" } })
            .mockResolvedValueOnce({ data: true })
            .mockResolvedValueOnce({ data: null });
        deliver.mockResolvedValueOnce(undefined).mockRejectedValueOnce(Error("temporary"));
        await sendExpertMail();
        const { messageId, ...letter } = expertLetter(mail);
        expect(deliver).toHaveBeenCalledWith(mail.email, letter, messageId, { award: expect.any(Buffer) });
        expect(rpc).toHaveBeenCalledWith("expert_dispatch", {
            p_action: "sent",
            p_id: mail.id,
            p_lease: mail.lease,
        });
        expect(rpc).toHaveBeenCalledWith("expert_dispatch", {
            p_action: "failed",
            p_id: "second",
            p_lease: mail.lease,
        });
        warning.mockRestore();
    });
    it("retries acknowledgement on the same lease without sending twice or logging addresses", async () => {
        const warning = vi.spyOn(console, "warn").mockImplementation(() => {});
        try {
            rpc.mockClear()
                .mockResolvedValueOnce({ data: mail })
                .mockRejectedValueOnce(Error(mail.email))
                .mockResolvedValueOnce({ data: true })
                .mockResolvedValueOnce({ error: { message: mail.email } });
            deliver.mockClear().mockResolvedValueOnce(undefined);
            await sendExpertMail();
            expect(deliver).toHaveBeenCalledTimes(1);
            expect(rpc.mock.calls[2]).toEqual(rpc.mock.calls[1]);
            expect(rpc.mock.calls[1][1]).toEqual({ p_action: "sent", p_id: mail.id, p_lease: mail.lease });
            expect(warning).toHaveBeenCalledWith("Expert mail queue unavailable");
            expect(JSON.stringify(warning.mock.calls)).not.toContain(mail.email);
        } finally {
            warning.mockRestore();
        }
    });
});
