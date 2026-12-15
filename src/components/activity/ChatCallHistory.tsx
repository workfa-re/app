"use client";
import { APP_ORIGIN } from "@/lib/app-origin";

import { useCallback, useEffect, useRef, useState } from "react";
import { CalendarClock, PhoneIncoming, PhoneMissed, PhoneOutgoing, Video } from "lucide-react";
import { supabaseBrowser } from "@/lib/supabaseClient";
import { useChatDial } from "@/components/calls/ChatCalls";
import styles from "./ChatCallHistory.module.css";

type Kind = "audio" | "video";
export type CallEvent = {
    id: string;
    created_at: string;
    event_type: "invitation" | "call";
    kind: Kind;
    outgoing: boolean;
    state: "pending" | "accepted" | "cancelled" | "completed" | "declined" | "missed";
    starts_at: string | null;
    duration_seconds: number | null;
};

// Preserve both generations of messages. Only a literal, complete meeting link is an invitation.
const meetingLink = /^Zum Anruf beitreten\n(https:\/\/(?:my\.jobbridge\.app|app\.workfa\.re|app\.jobbridge\.app)\/app-home\/meeting\/[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12})$/i;

export function meetingInvitation(text: string) {
    const url = meetingLink.exec(text)?.[1];
    return url ? APP_ORIGIN + new URL(url).pathname : undefined;
}

export function useCallHistory(thread: string, owner?: string | null) {
    const key = thread + "/" + (owner ?? "");
    const [snapshot, setSnapshot] = useState<{
        key: string;
        events: CallEvent[];
        older: boolean;
        error: string;
        observedAt: number;
    }>();
    const [request, setRequest] = useState({ key, pages: 1 });
    const page = request.key === key ? request.pages : 1;
    const [version, setVersion] = useState(0);
    const refresh = useCallback(() => setVersion((v) => v + 1), []);
    useEffect(() => {
        if (!owner) return;
        let alive = true,
            busy = false;
        async function load() {
            if (busy || document.hidden) return;
            busy = true;
            const rows: CallEvent[] = [];
            let older = false;
            try {
                for (let i = 0; i < page; i++) {
                    const last = rows.at(-1);
                    const { data, error } = await supabaseBrowser.rpc("chat_call_events", {
                        p_thread: thread,
                        p_before: last?.created_at ?? null,
                        p_before_id: last?.id ?? null,
                    });
                    if (error) throw error;
                    if (!alive) return;
                    const items = (data || []) as CallEvent[];
                    rows.push(...items);
                    if (items.length < 40 || i === page - 1) {
                        older = items.length === 40;
                        break;
                    }
                }
                if (alive) {
                    setSnapshot({ key, events: rows, older, error: "", observedAt: Date.now() });
                }
            } catch {
                if (alive)
                    setSnapshot((old) => ({
                        key,
                        events: old?.key === key ? old.events : [],
                        older: old?.key === key && old.older,
                        observedAt: old?.observedAt ?? 0,
                        error: "Anrufverlauf konnte nicht geladen werden.",
                    }));
            } finally {
                busy = false;
            }
        }
        void load();
        const timer = window.setInterval(load, 6500);
        document.addEventListener("visibilitychange", load);
        return () => {
            alive = false;
            window.clearInterval(timer);
            document.removeEventListener("visibilitychange", load);
        };
    }, [key, thread, owner, page, version]);
    const current = snapshot?.key === key ? snapshot : null;
    return {
        events: current?.events ?? [],
        older: current?.older ?? false,
        observedAt: current?.observedAt ?? 0,
        error: current?.error ?? "",
        loadOlder: () => setRequest({ key, pages: page + 1 }),
        refresh,
    };
}

// An invitation uses the same ID as its regular chat message. Render it once in the chronological stream.
export function mergeCallEvents<T>(
    items: readonly T[],
    events: readonly CallEvent[],
    id: (item: T) => string,
    time: (item: T) => string | null | undefined,
) {
    const byId = new Map(events.map((item) => [item.id, item]));
    const merged: { key: string; at: string; entry: T | null; event: CallEvent | null }[] = items.map((entry) => {
        const key = id(entry),
            event = byId.get(key) ?? null;
        byId.delete(key);
        return { key, at: time(entry) ?? "", entry, event };
    });
    for (const event of byId.values()) merged.push({ key: event.id, at: event.created_at, entry: null, event });
    return merged.sort((a, b) => (Date.parse(a.at) || 0) - (Date.parse(b.at) || 0));
}

function clock(value: string) {
    return new Date(value).toLocaleTimeString("de-DE", { hour: "2-digit", minute: "2-digit" });
}
export function ChatCallEvent({
    item,
    thread,
    writable,
    refresh,
    observedAt,
}: {
    item: CallEvent;
    thread: string;
    writable: boolean;
    refresh: () => void;
    observedAt: number;
}) {
    const dial = useChatDial();
    const [busy, setBusy] = useState(false),
        [error, setError] = useState("");
    const invite = item.event_type === "invitation",
        missed = item.state === "missed",
        video = item.kind === "video";
    const Icon = invite
        ? CalendarClock
        : missed
          ? PhoneMissed
          : video
            ? Video
            : item.outgoing
              ? PhoneOutgoing
              : PhoneIncoming;
    const mode = video ? "Videoanruf" : "Audioanruf",
        future = item.starts_at && Date.parse(item.starts_at) > observedAt;
    const seconds = item.duration_seconds;
    const duration =
        seconds == null ? "" : Math.floor(seconds / 60) + ":" + String(seconds % 60).padStart(2, "0") + " Min.";
    const status = invite
        ? (
              {
                  pending: future ? "Vorgeschlagen" : "Abgelaufen",
                  accepted: "Zugesagt",
                  declined: "Abgelehnt",
                  cancelled: "Abgesagt",
              } as Record<string, string>
          )[item.state]
        : missed
          ? item.outgoing
              ? "Nicht erreicht"
              : "Verpasst"
          : item.state === "declined"
            ? "Abgelehnt"
            : duration;
    async function reply(action: "accept" | "decline" | "cancel") {
        if (busy) return;
        setBusy(true);
        setError("");
        try {
            const { error } = await supabaseBrowser.rpc("chat_reply_call", {
                p_thread: thread,
                p_message: item.id,
                p_action: action,
            });
            if (error) throw error;
            refresh();
        } catch {
            setError("Antwort konnte nicht gespeichert werden.");
        } finally {
            setBusy(false);
        }
    }
    const canJoin = invite && item.state === "accepted";
    return (
        <article className={styles.card} data-missed={missed && !item.outgoing}>
            <Icon size={19} aria-hidden="true" />
            <div>
                <strong>{invite ? (video ? "Geplanter Videoanruf" : "Geplantes Telefonat") : mode}</strong>
                <p>
                    {invite && item.starts_at
                        ? new Date(item.starts_at).toLocaleString("de-DE", {
                              dateStyle: "medium",
                              timeStyle: "short",
                          })
                        : (item.outgoing ? "Ausgehend" : "Eingehend") + " · " + clock(item.created_at)}
                    {status && " · " + status}
                </p>
                {writable && (
                    <div className={styles.actions}>
                        {invite && future && !item.outgoing && item.state === "pending" && (
                            <button disabled={busy} onClick={() => void reply("accept")}>
                                Zusagen
                            </button>
                        )}
                        {invite && future && ["pending", "accepted"].includes(item.state) && (
                            <button
                                disabled={busy}
                                onClick={() => void reply(item.outgoing ? "cancel" : "decline")}
                            >
                                {item.outgoing || item.state === "accepted" ? "Absagen" : "Ablehnen"}
                            </button>
                        )}
                        {(!invite || canJoin) && (
                            <button onClick={() => dial(thread, item.kind)}>
                                {invite ? "Anrufen" : item.outgoing ? "Erneut anrufen" : "Zurückrufen"}
                            </button>
                        )}
                    </div>
                )}
                {error && <small role="alert">{error}</small>}
            </div>
        </article>
    );
}

const localInput = (date: Date) =>
    new Date(date.getTime() - date.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
export function PlanCallDialog({
    thread,
    onClose,
    onSent,
}: {
    thread: string;
    onClose: () => void;
    onSent: () => void;
}) {
    const modal = useRef<HTMLDialogElement>(null);
    const [time, setTime] = useState(() => localInput(new Date(Date.now() + 3600000))),
        [kind, setKind] = useState<Kind>("audio");
    const [busy, setBusy] = useState(false),
        [error, setError] = useState("");
    const nonce = useRef<string>("");
    useEffect(() => {
        const dialog = modal.current;
        dialog?.showModal();
        return () => {
            dialog?.close();
        };
    }, []);
    async function submit(event: React.FormEvent) {
        event.preventDefault();
        if (busy) return;
        const at = new Date(time);
        if (!Number.isFinite(at.getTime()) || at.getTime() <= Date.now()) {
            setError("Wähle einen zukünftigen Zeitpunkt.");
            return;
        }
        setBusy(true);
        setError("");
        try {
            nonce.current ||= crypto.randomUUID();
            const { error } = await supabaseBrowser.rpc("chat_plan_call", {
                p_thread: thread,
                p_nonce: nonce.current,
                p_starts_at: at.toISOString(),
                p_kind: kind,
            });
            if (error) throw error;
            onSent();
            onClose();
        } catch {
            setError("Die Einladung konnte nicht gesendet werden.");
        } finally {
            setBusy(false);
        }
    }
    return (
        <dialog
            ref={modal}
            aria-label="Telefonat planen"
            className={styles.dialog}
            onCancel={(e) => {
                e.preventDefault();
                if (!busy) onClose();
            }}
        >
            <form onSubmit={submit}>
                <h2>Telefonat planen</h2>
                <label>
                    Datum und Uhrzeit
                    <input
                        required
                        autoFocus
                        type="datetime-local"
                        value={time}
                        onChange={(e) => {
                            setTime(e.target.value);
                            nonce.current = "";
                        }}
                    />
                </label>
                <label>
                    Anrufart
                    <select
                        value={kind}
                        onChange={(e) => {
                            setKind(e.target.value as Kind);
                            nonce.current = "";
                        }}
                    >
                        <option value="audio">Audioanruf</option>
                        <option value="video">Videoanruf</option>
                    </select>
                </label>
                {error && <p role="alert">{error}</p>}
                <div className={styles.actions}>
                    <button type="button" onClick={onClose} disabled={busy}>
                        Abbrechen
                    </button>
                    <button type="submit" disabled={busy}>
                        {busy ? "Wird gesendet …" : "Einladung senden"}
                    </button>
                </div>
            </form>
        </dialog>
    );
}
