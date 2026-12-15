"use server";

import { z } from "zod";
import { supabaseServer } from "@/lib/supabaseServer";
import { getSupabaseAdminClient } from "@/lib/supabase/admin";
import { appReturnOrigin } from "@/lib/app-return-origin.server";
import { familyItem, familyOperation, type FamilyOperation, type FamilyResult } from "@/lib/guardian/family-requests";
import { guardianEmail } from "@/lib/guardian/validation";
import { sendFamilyRequest } from "@/lib/guardian/permission-mail.server";

const response = z.object({
    items: z.array(familyItem).max(32), child: z.boolean(),
    changed: z.uuid().nullable(), recipient: z.string().nullable(),
}).strict();
const problems: Record<string, string> = {
    limit: "Du kannst innerhalb von 24 Stunden fünf Anfragen stellen.",
    duplicate: "Für dieses Fach gibt es bereits eine offene oder erlaubte Anfrage.",
    retry: "Bitte warte vor dem nächsten Versand eine Minute.",
    changed: "Über diese Anfrage wurde schon entschieden. Bitte aktualisiere die Übersicht.",
};
const unavailable = { error: "Bitte prüfe deine Verbindung im Familienbereich und lade die Anfragen neu." };

export async function familyRequests(owner: string, relationship: string, operation: FamilyOperation): Promise<FamilyResult> {
    const input = familyOperation.safeParse(operation);
    if (!input.success || !z.uuid().safeParse(relationship).success || !z.uuid().safeParse(owner).success)
        return { error: "Prüfe bitte Fach, Klasse und Höchstbetrag." };
    try {
        const session = await supabaseServer();
        const { data: { user }, error } = await session.auth.getUser();
        if (error || !user || user.id !== owner || !user.email_confirmed_at) return unavailable;
        const { action, ...params } = input.data;
        const client = getSupabaseAdminClient();
        const args = { p_actor: user.id, p_link: relationship };
        const result = await client.rpc("guardian_family_requests", { ...args, p_action: action, p_input: params });
        if (result.error) return unavailable;
        const failure = z.object({ error: z.string() }).safeParse(result.data);
        if (failure.success) return { error: problems[failure.data.error] ?? unavailable.error };
        const { items, recipient, changed } = response.parse(result.data);
        const item = items.find(row => row.id === changed);
        // Delivery can fail after commit. Never replay the decision or expose
        // the other account's email, raw RPC response or SMTP errors.
        if (action === "list") return { items };
        if (!item || !recipient) return unavailable;
        try {
            const origin = new URL(await appReturnOrigin(process.env.NEXT_PUBLIC_SITE_URL || process.env.APP_ORIGIN || ""));
            if (origin.protocol !== "https:" || origin.username || origin.password || origin.pathname !== "/" || origin.search || origin.hash)
                throw new Error("invalid_origin");
            await sendFamilyRequest(guardianEmail.parse(recipient), item, new URL("/guardian/access", origin).href);
        } catch {
            return { items, notice: "Im Familienbereich gespeichert. Die E-Mail konnte nicht gesendet werden." };
        }
        // A failed acknowledgement must never cause an automatic duplicate send.
        await client.rpc("guardian_family_requests", { ...args, p_action: "mailed", p_input: { id: item.id, status: item.status } })
            .then(() => undefined, () => undefined);
        item.resend = false;
        return { items, notice: action === "resend" ? "E-Mail gesendet." : "Gespeichert und per E-Mail mitgeteilt." };
    } catch { return unavailable; }
}
