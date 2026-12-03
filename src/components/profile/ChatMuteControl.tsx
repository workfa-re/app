"use client";

import { Bell, BellOff } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import styles from "./ProfileAvatar.module.css";

export type ProfileChat = { id: string; kind: "job" | "direct"; owner: string };

export function ChatMuteControl({ chat }: { chat: ProfileChat }) {
    const [muted, setMuted] = useState<boolean | null>(null);
    const [pending, setPending] = useState(false);
    const [failed, setFailed] = useState(false);
    const [retry, setRetry] = useState(0);
    const busy = useRef(false);

    useEffect(() => {
        let active = true;
        setFailed(false);
        void import("@/lib/supabaseClient").then(({ supabaseBrowser }) =>
            supabaseBrowser.rpc("chat_push_thread_muted", { p_kind: chat.kind, p_conversation: chat.id }))
            .then(({ data, error }) => {
                if (active) { setFailed(Boolean(error)); setMuted(error ? null : data); }
            }).catch(() => { if (active) setFailed(true); });
        return () => { active = false; };
    }, [chat.kind, chat.id, chat.owner, retry]);

    async function change() {
        if (muted === null || busy.current) return;
        busy.current = true;
        setPending(true);
        setFailed(false);
        try {
            const { supabaseBrowser } = await import("@/lib/supabaseClient");
            const { error } = await supabaseBrowser.rpc("chat_push_set_thread_muted", {
                p_kind: chat.kind, p_conversation: chat.id, p_muted: !muted, p_owner: chat.owner,
            });
            if (error) throw error;
            setMuted(!muted);
        } catch { setFailed(true); }
        finally { busy.current = false; setPending(false); }
    }

    return <div>
        <label className={styles.mute}>
            {muted ? <BellOff size={19} aria-hidden /> : <Bell size={19} aria-hidden />}
            <span>Chat stummschalten</span>
            <input type="checkbox" role="switch" checked={muted === true} disabled={muted === null || pending} onChange={() => void change()} />
        </label>
        {failed && <button className={styles.retry} type="button" onClick={() => setRetry(value => value + 1)}>Einstellung erneut laden</button>}
    </div>;
}
