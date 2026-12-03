"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { supabaseBrowser } from "@/lib/supabaseClient";

export function useChatTyping(threadId: string, userId: string | null | undefined, enabled: boolean, direct = false) {
    const [partnerTyping, setPartnerTyping] = useState(false);
    const change = useRef<(active: boolean) => void>(() => {});
    useEffect(() => {
        setPartnerTyping(false);
        if (!enabled || !userId) return;
        const id = threadId.toLowerCase();
        let idle: ReturnType<typeof setTimeout>;
        let expiry: ReturnType<typeof setTimeout>;
        let lastPulse = 0;
        let lastInput = 0;
        let disposed = false;
        const channel = supabaseBrowser.channel((direct ? "direct:" : "activity:") + id, {
            config: { private: true, broadcast: { self: false, ack: false } },
        }).on("broadcast", { event: "typing" }, ({ payload }) => {
            if (disposed || document.hidden || payload?.application_id !== id || !payload?.user_id || payload.user_id === userId) return;
            clearTimeout(expiry);
            const active = payload.is_typing === true;
            setPartnerTyping(active);
            if (active) expiry = setTimeout(() => setPartnerTyping(false), 4000);
        }).subscribe(status => {
            if (status === "SUBSCRIBED" && !disposed && Date.now() - lastInput < 1800) {
                lastPulse = Date.now();
                broadcast(true);
            }
        });
        const broadcast = (active: boolean) => {
            if (channel.state !== "joined") return;
            void channel.send({ type: "broadcast", event: "typing", payload: {
                application_id: id, user_id: userId, is_typing: active,
            } });
        };
        function update(active: boolean) {
            clearTimeout(idle);
            lastInput = active ? Date.now() : 0;
            if (active) {
                if (Date.now() - lastPulse >= 700 && channel.state === "joined") {
                    lastPulse = Date.now();
                    broadcast(true);
                }
                idle = setTimeout(() => update(false), 1800);
            } else if (lastPulse) {
                lastPulse = 0;
                broadcast(false);
            }
        }
        change.current = update;
        const visibility = () => {
            if (document.hidden) { update(false); setPartnerTyping(false); }
        };
        document.addEventListener("visibilitychange", visibility);
        return () => {
            disposed = true;
            update(false);
            clearTimeout(expiry);
            change.current = () => {};
            document.removeEventListener("visibilitychange", visibility);
            void supabaseBrowser.removeChannel(channel);
        };
    }, [threadId, userId, enabled, direct]);
    const noteTyping = useCallback((value: string) => change.current(Boolean(value.trim())), []);
    const stopTyping = useCallback(() => change.current(false), []);
    return { partnerTyping, noteTyping, stopTyping };
}
