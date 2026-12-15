"use client";
import { canonicalAppOrigin } from "@/lib/app-origin";

import { useState, useEffect, useCallback, useRef } from "react";
import { supabaseBrowser } from "@/lib/supabaseClient";

import { readBrandStorage, writeBrandStorage } from "@/lib/brand-storage";
import { getSafeInternalRedirect } from "@/lib/safe-redirect";

const COOLDOWN_SECONDS = 60;
const STORAGE_PREFIX = "workfare-confirmation-email-last-sent:";

const normalizeEmail = (value: string) => value.trim().toLowerCase();

function getStorageKey(email: string) {
    return `${STORAGE_PREFIX}${normalizeEmail(email)}`;
}

type SentAt = { key: string; time: number };

function getRemainingCooldown(email: string, lastSent: SentAt | null): number {
    if (typeof window === "undefined" || !email) return 0;

    const key = getStorageKey(email);
    let lastSentAt = lastSent?.key === key ? lastSent.time : 0;
    try {
        const saved = readBrandStorage(window.localStorage, key);
        lastSentAt = Math.max(lastSentAt, Number.parseInt(saved || "", 10) || 0);
    } catch {
        // If storage is blocked, the current page can still count down.
    }
    if (!lastSentAt) return 0;

    const elapsedSeconds = Math.floor((Date.now() - lastSentAt) / 1000);
    return Math.max(0, COOLDOWN_SECONDS - elapsedSeconds);
}

interface UseEmailResendReturn {
    cooldown: number;
    message: string;
    error: string | null;
    loading: boolean;
    resend: () => Promise<boolean>;
    forceResend: (successMessage?: string) => Promise<boolean>;
    markSent: (message?: string) => void;
}

/**
 * Hook für E-Mail-Resend mit Rate Limiting (60s Cooldown).
 */
export function useEmailResend(email: string, returnPath?: string): UseEmailResendReturn {
    const [cooldown, setCooldown] = useState(0);
    const [message, setMessage] = useState("");
    const [error, setError] = useState<string | null>(null);
    const [loading, setLoading] = useState(false);

    const lastSent = useRef<SentAt | null>(null);
    const startCooldown = useCallback(() => {
        const key = getStorageKey(email);
        const time = Date.now();
        lastSent.current = { key, time };
        setCooldown(COOLDOWN_SECONDS);
        try {
            writeBrandStorage(window.localStorage, key, String(time));
        } catch {
            // A storage error must not turn a successful email into a failed signup.
        }
    }, [email]);

    useEffect(() => {
        const syncCooldown = () => setCooldown(getRemainingCooldown(email, lastSent.current));
        syncCooldown();
        if (!email) return;
        const interval = window.setInterval(syncCooldown, 1000);
        return () => window.clearInterval(interval);
    }, [email]);

    const markSent = useCallback((nextMessage = "Bestätigungs-E-Mail mit Code wurde gesendet.") => {
        if (!email) return;

        startCooldown();
        setError(null);
        setMessage(nextMessage);
    }, [email, startCooldown]);

    const sendConfirmationEmail = useCallback(async (options?: {
        ignoreCooldown?: boolean;
        successMessage?: string;
    }) => {
        if ((!options?.ignoreCooldown && cooldown > 0) || !email) return false;

        setLoading(true);
        setMessage("");
        setError(null);

        try {
            const next = getSafeInternalRedirect(returnPath);
            const callback = next && typeof window !== "undefined" ? new URL("/auth/callback", canonicalAppOrigin(window.location.origin)) : null;
            if (callback && next) callback.searchParams.set("next", next);
            const { error: err } = await supabaseBrowser.auth.resend({
                type: "signup",
                email,
                ...(callback ? { options: { emailRedirectTo: callback.href } } : {}),
            });

            if (err?.message === "Error sending confirmation email") {
                throw new Error("Bestätigungs-E-Mail konnte nicht gesendet werden. Bitte versuche es später erneut.");
            }

            if (err) throw err;

            markSent(options?.successMessage || "Bestätigungs-E-Mail mit Code wurde erneut gesendet.");
            return true;
        } catch (err) {
            const isRateLimit =
                (err as { status?: number })?.status === 429 ||
                (err as Error)?.message?.includes("security purposes");

            if (isRateLimit) {
                startCooldown();
                setError("E-Mail kann nur alle 60 Sekunden gesendet werden. Prüfe deinen Spam-Ordner.");
            } else {
                setError((err as Error)?.message || "Fehler beim Senden.");
            }
            return false;
        } finally {
            setLoading(false);
        }
    }, [email, cooldown, markSent, returnPath, startCooldown]);

    const resend = useCallback(() => sendConfirmationEmail(), [sendConfirmationEmail]);

    const forceResend = useCallback((successMessage = "Neuer Bestätigungscode wurde gesendet.") => {
        return sendConfirmationEmail({
            ignoreCooldown: true,
            successMessage,
        });
    }, [sendConfirmationEmail]);

    return { cooldown, message, error, loading, resend, forceResend, markSent };
}
