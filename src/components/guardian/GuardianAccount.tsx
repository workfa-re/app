"use client";

import Link from "next/link";
import { useState, type FormEvent } from "react";
import { ArrowUpRight, ChevronRight, Loader2 } from "lucide-react";
import type { GuardianAccessContext } from "@/lib/guardian/types";
import styles from "./Guardian.module.css";

type Workspace = GuardianAccessContext["workspace"];
export type GuardianPasswordInput = { password: string; passwordConfirmation: string };

export function GuardianWorkspaceOffer({ workspace }: { workspace: Workspace }) {
    if (workspace.access === "child" || workspace.access === "unconfigured") return null;
    if (workspace.access === "provider_complete") return <Link href="/app-home" prefetch={false} className={styles.familyShortcut}>Zur Plattform<ArrowUpRight size={16} aria-hidden="true" /></Link>;
    return <Link href={workspace.providerSetupHref} prefetch={false} className={styles.familyShortcut}>
        {workspace.access === "provider_incomplete" ? "Einrichtung fortsetzen" : "Eigene Jobs anbieten"}<ArrowUpRight size={16} aria-hidden="true" />
    </Link>;
}

export function GuardianAccountSettings({ email, passwordConfigured, busy, notice, onSavePassword, onReauthenticate, requiredSetup = false }: {
    email: string | null;
    passwordConfigured: boolean | null;
    busy: boolean;
    notice: string | null;
    onSavePassword: (input: GuardianPasswordInput) => void;
    onReauthenticate: () => void;
    requiredSetup?: boolean;
}) {
    const [editing, setEditing] = useState(requiredSetup);
    const [mismatch, setMismatch] = useState(false);

    function submit(event: FormEvent<HTMLFormElement>) {
        event.preventDefault();
        if (busy) return;
        const form = new FormData(event.currentTarget);
        const password = String(form.get("password") || "");
        const passwordConfirmation = String(form.get("passwordConfirmation") || "");
        if (password !== passwordConfirmation) { setMismatch(true); return; }
        if (password.length < 10 || password.length > 128) return;
        setMismatch(false);
        onSavePassword({ password, passwordConfirmation });
        event.currentTarget.reset();
    }

    return <div className={styles.accountSettingsBody}>
            {passwordConfigured === false && <p className={styles.fieldHint}>Passwort für {email}</p>}
            {editing && passwordConfigured === false ? <form className={styles.form} onSubmit={submit} aria-busy={busy}>
                <label className={styles.field}>Neues Passwort<input name="password" type="password" autoComplete="new-password" minLength={10} maxLength={128} required disabled={busy} placeholder="Mindestens 10 Zeichen" /></label>
                <label className={styles.field}>Passwort wiederholen<input name="passwordConfirmation" type="password" autoComplete="new-password" minLength={10} maxLength={128} required disabled={busy} aria-invalid={mismatch || undefined} onInput={() => setMismatch(false)} /></label>
                {mismatch ? <p className={styles.fieldHint} role="alert">Die Passwörter stimmen noch nicht überein.</p> : null}
                <div className={styles.actions}>
                    <button type="submit" className={`${styles.action} ${styles.glass}`} disabled={busy}>{busy ? <Loader2 size={16} className={styles.spinner} aria-hidden="true" /> : null}{busy ? "Wird gespeichert …" : "Passwort speichern"}</button>
                    {!requiredSetup ? <button type="button" className={styles.quiet} disabled={busy} onClick={() => { setEditing(false); setMismatch(false); }}>Abbrechen</button> : null}
                </div>
                <button type="button" className={styles.quiet} disabled={busy} onClick={onReauthenticate}>Zugang mit neuem E-Mail-Code bestätigen</button>
            </form> : passwordConfigured === false ? <button type="button" className={styles.quiet} disabled={busy} onClick={() => setEditing(true)}>Passwort festlegen<ChevronRight size={15} aria-hidden="true" /></button> : <Link href="/auth/forgot-password" prefetch={false} className={styles.quiet}>Passwort zurücksetzen<ChevronRight size={15} aria-hidden="true" /></Link>}
            {notice ? <p className={styles.fieldHint} role="status">{notice}</p> : null}
    </div>;
}
