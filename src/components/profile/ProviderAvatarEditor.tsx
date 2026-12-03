"use client";

import { useId, useRef, useState } from "react";
import { Camera, Loader2 } from "lucide-react";
import styles from "./ProfileEditForm.module.css";

export function ProviderAvatarEditor({ owner, url, onSave }: { owner: string; url: string | null; onSave: (value: string | null) => void }) {
    const input = useRef<HTMLInputElement>(null);
    const description = useId();
    const [busy, setBusy] = useState(false);
    const [message, setMessage] = useState("");

    async function save(file: File | null) {
        if (busy) return;
        if (file && file.size > 5 * 1024 * 1024) { setMessage("Das Foto darf höchstens 5 MB groß sein."); return; }
        setBusy(true);
        setMessage("");
        try {
            const form = new FormData();
            form.set("owner", owner);
            form.set("previous", url || "");
            if (file) form.set("photo", file); else form.set("remove", "1");
            const response = await fetch("/api/profile/avatar", {
                method: "POST", headers: { "x-jobbridge-profile": "portrait" }, body: form,
            });
            const result = await response.json();
            if (!response.ok) throw new Error(result.error || "Das Profilbild konnte nicht gespeichert werden.");
            onSave(result.url);
            setMessage(file ? "Profilbild gespeichert." : "Profilbild entfernt.");
        } catch (error) {
            setMessage(error instanceof Error ? error.message : "Das Profilbild konnte nicht gespeichert werden.");
        } finally { setBusy(false); }
    }

    return <div className={styles.portraitControls} aria-busy={busy}>
        <input ref={input} hidden type="file" accept="image/jpeg,image/png,image/webp" onChange={event => {
            const file = event.target.files?.[0];
            event.target.value = "";
            if (file) void save(file);
        }} />
        <button className={styles.button} aria-describedby={message ? description : undefined} type="button" disabled={busy} onClick={() => input.current?.click()}>
            {busy ? <Loader2 className={styles.spinner} aria-hidden="true" /> : <Camera aria-hidden="true" />}
            {url ? "Profilbild ändern" : "Profilbild hinzufügen"}
        </button>
        {url && <button className={styles.portraitRemove} disabled={busy} type="button" onClick={() => void save(null)}>Foto entfernen</button>}
        <span id={description} role="status" className={styles.portraitStatus}>{message}</span>
    </div>;
}
