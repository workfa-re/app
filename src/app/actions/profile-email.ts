"use server";

import { getAuthState } from "@/lib/auth";
import { requestAccountEmailChange } from "@/lib/account-email.server";
import { PaymentFlowError } from "@/lib/payments/runtime.server";

const unavailable = "Die Änderung konnte nicht angefordert werden. Bitte versuche es später erneut.";

export async function changeProfileEmail(owner: string, email: string) {
    try {
        const state = await getAuthState();
        if (state.state !== "ready" || !state.profile || state.profile.id !== owner || state.session.user.id !== owner
            || !state.session.user.email || !state.session.user.email_confirmed_at
            || !["job_provider", "job_seeker"].includes(state.profile.account_type ?? "")) {
            return { error: "Bitte melde dich erneut an." } as const;
        }
        const origin = new URL(process.env.NEXT_PUBLIC_SITE_URL || process.env.APP_ORIGIN || "");
        if (origin.protocol !== "https:" || origin.username || origin.password || process.env.WORKFARE_DEMO_ENABLED === "true"
            || process.env.WORKFARE_PAY_MODE === "local_simulation") {
            return { error: unavailable } as const;
        }
        const result = await requestAccountEmailChange(email, owner, state.session.user.email, origin.origin, "/app-home/profile");
        return { status: result.status } as const;
    } catch (error) {
        if (error instanceof PaymentFlowError) {
            switch (error.code) {
                case "invalid_email":
                    return { error: "Gib eine gültige E-Mail-Adresse ein." } as const;
                case "account_email_family_review_required":
                    return { error: "Die Adresse ist mit einer Familienfreigabe verknüpft. Bitte schließe zuerst die Auszahlungsfreigabe ab oder kontaktiere den Support." } as const;
                case "email_change_rate_limited":
                    return { error: "Bitte warte kurz, bevor du eine weitere Bestätigung anforderst." } as const;
            }
        }
        return { error: unavailable } as const;
    }
}
