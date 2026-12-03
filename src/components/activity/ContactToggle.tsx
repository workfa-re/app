"use client";
import { useEffect, useState } from "react";
import { Check, UserRoundPlus } from "lucide-react";
import { supabaseBrowser } from "@/lib/supabaseClient";
import styles from "./ContactChat.module.css";

export function ContactToggle({ thread, partner }: { thread: string; partner: string }) {
    const [saved, setSaved] = useState<boolean | null>(null);
    const [pending, setPending] = useState(false);
    const [error, setError] = useState("");
    const [attempt, setAttempt] = useState(0);
    useEffect(() => {
        let active = true;
        setSaved(null); setError("");
        void supabaseBrowser.rpc("chat_contacts").then(({ data, error }) => {
            if (!active) return;
            if (error) setError("Kontakte konnten nicht geladen werden.");
            else setSaved((data ?? []).some((contact: { profile_id: string }) => contact.profile_id === partner));
        });
        return () => { active = false; };
    }, [partner, attempt]);

    async function toggle() {
        if (saved === null) { setAttempt(i => i + 1); return; }
        setPending(true); setError("");
        try {
            const result = await supabaseBrowser.rpc("chat_save_contact", { p_application_id: thread, p_save: !saved });
            if (result.error) throw result.error;
            setSaved(!saved);
        } catch { setError("Der Kontakt konnte nicht geändert werden."); }
        finally { setPending(false); }
    }
    return <div>
        <button type="button" className={styles.toggle} onClick={() => void toggle()} aria-pressed={saved ?? false}
            disabled={pending || (saved === null && !error)}>
            {saved ? <Check size={17}/> : <UserRoundPlus size={17}/>}
            {saved ? "Aus Kontakten entfernen" : saved === null && error ? "Erneut laden" : "Kontakt speichern"}
        </button>
        {error && <p className={styles.error} role="alert">{error}</p>}
    </div>;
}
