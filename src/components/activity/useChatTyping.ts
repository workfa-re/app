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
            if (disposed || payload?.application_id !== id || !payload?.user_id || payload.user_id === userId) return;
            clearTimeout(expiry);
            const active = payload.is_typing === true;
            setPartnerTyping(active);
            if (active) expiry = setTimeout(() => setPartnerTyping(false), 5000);
        });
        let generation = 0;
        const broadcast = async (active: boolean) => {
            const pulse = ++generation;
            const payload = { application_id: id, user_id: userId, is_typing: active };
            try {
                if (channel.state === "joined") {
                    await channel.send({ type: "broadcast", event: "typing", payload });
                } else {
                    await supabaseBrowser.realtime.setAuth();
                    if (disposed || generation !== pulse) return;
                    await channel.httpSend("typing", payload, { timeout: 2000 });
                }
            } catch { /* Presence is ephemeral. The next edit or socket join refreshes it. */ }
        };
        // Refresh the socket JWT before authorizing a private topic after login or foregrounding.
        void supabaseBrowser.realtime.setAuth().catch(() => {}).then(() => {
            if (disposed) return;
            channel.subscribe(status => {
                if (status === "SUBSCRIBED" && !disposed && Date.now() - lastInput < 3000) {
                    lastPulse = Date.now();
                    void broadcast(true);
                }
            });
        });
        function update(active: boolean) {
            clearTimeout(idle);
            lastInput = active ? Date.now() : 0;
            if (active) {
                if (Date.now() - lastPulse >= 700) {
                    lastPulse = Date.now();
                    void broadcast(true);
                }
                idle = setTimeout(() => update(false), 3000);
            } else if (lastPulse) {
                lastPulse = 0;
                void broadcast(false);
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
