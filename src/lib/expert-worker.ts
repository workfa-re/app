import "server-only";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import sharp from "sharp";
import { getSupabaseAdminClient } from "@/lib/supabase/admin";
import { deliver, guardianMailConfigured } from "@/lib/guardian/permission-mail.server";
import { expertLetter, type ExpertMessage } from "./expert-mail";

let artwork: Buffer | undefined;
export async function sendExpertLetter(mail: ExpertMessage, sample = false) {
    const { messageId, ...letter } = expertLetter(mail, sample);
    if (mail.event === "approved" && !artwork) {
        const source = await readFile(join(process.cwd(), "public", "illustrations", "auszeichnung.svg"));
        artwork = await sharp(source).resize(210).png().toBuffer();
    }
    await deliver(mail.email, letter, messageId, mail.event === "approved" ? { award: artwork } : {});
}

let running = false;
let timer: ReturnType<typeof setInterval> | undefined;
export async function sendExpertMail() {
    if (running || !guardianMailConfigured()) return;
    running = true;
    try {
        const db = getSupabaseAdminClient();
        for (let count = 0; count < 10; count++) {
            const { data, error } = await db.rpc("expert_dispatch", { p_action: "next" });
            if (error || !data) return;
            if (typeof data === "object" && "skipped" in data) continue;
            const mail = data as unknown as ExpertMessage;
            let sent = false;
            try {
                await sendExpertLetter(mail);
                sent = true;
            } catch {
                // Leave delivery errors and recipient data out of server logs.
                console.warn("Expert mail delivery deferred");
            }
            const result = await db.rpc("expert_dispatch", {
                p_action: sent ? "sent" : "failed",
                p_id: mail.id,
                p_lease: mail.lease,
            });
            if (result.error) return;
        }
    } finally {
        running = false;
    }
}

export function startExpertWorker() {
    if (timer) return;
    const tick = () => {
        void sendExpertMail().catch(() => console.warn("Expert mail queue unavailable"));
    };
    tick();
    timer = setInterval(tick, 15000);
    timer.unref();
}
