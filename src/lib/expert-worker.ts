import "server-only";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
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

// A lost database response must not trigger another SMTP delivery. The same
// lease can only be acknowledged once, even when the first reply went missing.
async function acknowledge(
    db: ReturnType<typeof getSupabaseAdminClient>,
    mail: ExpertMessage,
    sent: boolean,
) {
    for (const wait of [0, 250, 1000]) {
        if (wait) await delay(wait);
        try {
            const result = await db.rpc("expert_dispatch", {
                p_action: sent ? "sent" : "failed",
                p_id: mail.id,
                p_lease: mail.lease,
            });
            if (!result.error && typeof result.data === "boolean") {
                if (!result.data) console.warn("Expert mail lease already closed or expired");
                return;
            }
        } catch {
            // Retry the acknowledgement only. Never log the payload or the transport error.
        }
    }
    console.warn("Expert mail acknowledgement unavailable");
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
            if (error) {
                console.warn("Expert mail queue unavailable");
                return;
            }
            if (!data) return;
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
            await acknowledge(db, mail, sent);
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
    timer = setInterval(tick, 5000);
    timer.unref();
}
