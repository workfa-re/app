"use client";

import { useEffect, useRef, useState } from "react";
import { Check, Copy, Link2, Loader2, Share2, ShieldAlert } from "lucide-react";
import { createFamilyInvitation } from "@/app/actions/guardian";
import type { FamilyInvitationDirection } from "@/lib/guardian/types";
import { guardianAction, invitationLink } from "./guardian-client";
import styles from "./Guardian.module.css";

export function FamilyInvitation({ direction = "child_to_guardian", existing = false, consentRequired = true }: {
    direction?: FamilyInvitationDirection;
    existing?: boolean;
    consentRequired?: boolean;
}) {
    const [invitation, setInvitation] = useState<{ url: string; expiresAt: string } | null>(null);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const [copied, setCopied] = useState(false);
    const [shareAvailable, setShareAvailable] = useState(false);
    const [manualCopy, setManualCopy] = useState(false);
    const reverse = direction === "guardian_to_child";
    const needsParent = !reverse && consentRequired;
    const message = reverse ? "Ich möchte dich bei JobBridge mit meinem Familienkonto verbinden. Nimm die Einladung bitte in deinem eigenen Konto an."
        : needsParent ? "Ich möchte mich bei JobBridge auf Jobs bewerben. Kannst du als Elternteil bitte die Freigabe prüfen und bestätigen?"
        : "Möchtest du dein JobBridge-Konto mit meinem Familienkonto verbinden?";
    const mounted = useRef(false);
    const inFlight = useRef(false);
    const copyTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

    useEffect(() => {
        mounted.current = true;
        return () => { mounted.current = false; if (copyTimer.current) clearTimeout(copyTimer.current); };
    }, []);

    useEffect(() => {
        if (!invitation) return;
        const check = () => {
            if (Date.parse(invitation.expiresAt) > Date.now()) return;
            setInvitation(null);
            setManualCopy(false);
            setCopied(false);
            setError("Die Einladung ist abgelaufen. Du kannst einen neuen Link erstellen.");
        };
        const interval = setInterval(check, 30_000);
        check();
        return () => clearInterval(interval);
    }, [invitation]);

    async function prepare() {
        if (inFlight.current) return;
        inFlight.current = true; setBusy(true); setError(null);
        try {
            const result = await guardianAction(() => createFamilyInvitation(direction));
            if (!mounted.current) return;
            if (!result.success) { setError(result.error); return; }
            if (!result.token || !Number.isFinite(Date.parse(result.expires_at)) || Date.parse(result.expires_at) <= Date.now()) {
                setError("Die Einladung konnte nicht vorbereitet werden. Bitte versuche es erneut."); return;
            }
            setInvitation({ url: invitationLink(window.location.origin, result.token), expiresAt: result.expires_at });
            setShareAvailable(typeof navigator.share === "function");
        } catch { if (mounted.current) setError("Die Einladung konnte nicht bestätigt werden. Bitte versuche es erneut."); }
        finally { inFlight.current = false; if (mounted.current) setBusy(false); }
    }

    function validLink() {
        if (invitation && Date.parse(invitation.expiresAt) > Date.now()) return invitation.url;
        setInvitation(null);
        setCopied(false);
        setManualCopy(false);
        setError("Der Link ist abgelaufen. Erstelle einen neuen Link.");
        return null;
    }

    async function copy() {
        const url = validLink();
        if (!url) return;
        setError(null);
        try {
            await navigator.clipboard.writeText(url);
            if (!mounted.current) return;
            setManualCopy(false);
            setCopied(true);
            if (copyTimer.current) clearTimeout(copyTimer.current);
            copyTimer.current = setTimeout(() => { if (mounted.current) setCopied(false); }, 2500);
        } catch { if (mounted.current) setManualCopy(true); }
    }

    async function share() {
        const url = validLink();
        if (!url || !navigator.share) return;
        setError(null);
        try { await navigator.share({ title: "Einladung zu JobBridge", text: message, url }); }
        catch (error) { if (mounted.current && !(error instanceof DOMException && error.name === "AbortError")) setError("Die Einladung konnte nicht geteilt werden. Kopiere stattdessen den Link."); }
    }

    return <div className={styles.invite}>
        <p className={styles.inviteIntro}>{reverse
            ? "Schick den Link deinem Kind. Ist es unter 18, erteilst du anschließend hier die Elternfreigabe."
            : needsParent
                ? "Schick den Link nur deiner Mutter, deinem Vater oder deiner gesetzlichen Vertretung. Sie müssen selbst zustimmen."
                : "Schick den Link an dein Elternteil. Die Verbindung ist freiwillig."}</p>
        {needsParent && <p className={styles.familyWarning}>
            <ShieldAlert size={18} aria-hidden="true" />
            <span>Bestätigst du selbst oder umgehst die Freigabe, sperren wir dein Konto sofort und schließen dich von JobBridge-Angeboten aus.</span>
        </p>}
        {invitation ? <>
            <div className={styles.linkReady} role="status">
                <Check size={17} aria-hidden="true" />
                <span>{copied ? "Link kopiert" : "Link bereit"}</span>
                <time dateTime={invitation.expiresAt}>Gültig bis {new Intl.DateTimeFormat("de-DE", {
                    day: "numeric", month: "short", hour: "2-digit", minute: "2-digit",
                }).format(new Date(invitation.expiresAt))} Uhr</time>
            </div>
            <div className={styles.inviteActions}>
                {shareAvailable && <button type="button" className={styles.familyPrimary} onClick={() => void share()}>
                    <Share2 size={17} aria-hidden="true" />Link teilen
                </button>}
                <button type="button" className={shareAvailable ? styles.familySecondary : styles.familyPrimary} onClick={() => void copy()}>
                    {copied ? <Check size={17} aria-hidden="true" /> : <Copy size={17} aria-hidden="true" />}{copied ? "Kopiert" : "Link kopieren"}
                </button>
            </div>
            {manualCopy && <label className={styles.field}>Link markieren und kopieren
                <input type="text" readOnly value={invitation.url} onFocus={event => event.currentTarget.select()} onClick={event => event.currentTarget.select()} />
            </label>}
        </> : <button type="button" className={styles.familyPrimary} disabled={busy} onClick={() => void prepare()}>
            {busy ? <Loader2 size={17} className={styles.spinner} aria-hidden="true" /> : <Link2 size={17} aria-hidden="true" />}
            {busy ? "Link wird erstellt …" : existing ? "Link anzeigen" : "Link erstellen"}
        </button>}
        {error && <p className={styles.error} role="alert">{error}</p>}
    </div>;
}
