"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { ArrowLeft, Send } from "lucide-react";
import { supabaseBrowser } from "@/lib/supabaseClient";
import { UserProfileModal, type VisibleProfile } from "@/components/profile/UserProfileModal";
import { ChatCallButton } from "@/components/calls/ChatCalls";
import { ChatCallEvent, mergeCallEvents, useCallHistory, meetingInvitation } from "./ChatCallHistory";
import { ChatPhoto, PhotoPicker, PhotoPreview, photoCaption, useChatPhoto } from "./ChatPhotos";
import { ContactToggle } from "./ContactToggle";
import { useChatTyping } from "./useChatTyping";
import type { OpenThread } from "./ContactsWorkspace";
import styles from "./ContactChat.module.css";

type Message = { id: string; sender_id: string; content: string; created_at: string; has_photo: boolean; read_at: string | null; deleted_at: string | null };
const columns = "id,sender_id,content,created_at,has_photo,read_at,deleted_at";
const pageSize = 50;
function merge(existing: Message[], updates: Message[]) {
    const all = new Map(existing.map(m => [m.id, m]));
    for (const m of updates) {
        const previous = all.get(m.id);
        all.set(m.id, { ...m, read_at: m.read_at ?? previous?.read_at ?? null, deleted_at: m.deleted_at ?? previous?.deleted_at ?? null });
    }
    return [...all.values()].sort((a, b) => a.created_at.localeCompare(b.created_at) || a.id.localeCompare(b.id));
}

export function DirectConversation({ thread, userId, onBack }: { thread: OpenThread; userId: string; onBack: () => void }) {
    const [messages, setMessages] = useState<Message[]>([]);
    const [draft, setDraft] = useState("");
    const [canWrite, setCanWrite] = useState(false);
    const [loaded, setLoaded] = useState(false);
    const [hasOlder, setHasOlder] = useState(false);
    const [olderBusy, setOlderBusy] = useState(false);
    const [pending, setPending] = useState(false);
    const [historyError, setHistoryError] = useState("");
    const [sendError, setSendError] = useState("");
    const [profile, setProfile] = useState<VisibleProfile | null>(null);
    const [showProfile, setShowProfile] = useState(false);
    const viewport = useRef<HTMLDivElement>(null);
    const nearEnd = useRef(true);
    const sending = useRef(false);
    const initial = useRef(true);
    const request = useRef<{ draft: string; photo?: string; nonce: string } | null>(null);
    const attachment = useChatPhoto(thread.id);
    const callHistory = useCallHistory(thread.id,userId);
    const timeline = mergeCallEvents(messages,callHistory.events,m=>m.id,m=>m.created_at);
    const { partnerTyping, noteTyping, stopTyping } = useChatTyping(thread.id, userId, canWrite, true);
    const [revision, retry] = useState(0);

    useEffect(() => {
        let active = true;
        let inFlight = false;
        let again = false;
        async function refresh() {
            if (!active || document.hidden) return;
            if (inFlight) { again = true; return; }
            inFlight = true;
            try {
                const [history, access] = await Promise.all([
                    supabaseBrowser.from("chat_direct_messages").select(columns).eq("thread_id", thread.id)
                        .order("created_at", { ascending: false }).order("id", { ascending: false }).limit(pageSize),
                    supabaseBrowser.rpc("chat_direct_access", { p_thread: thread.id }),
                ]);
                if (!active) return;
                if (access.error || !access.data) { setCanWrite(false); throw Error(); }
                setCanWrite(access.data.can_write === true);
                if (history.error) throw history.error;
                const rows = history.data ?? [];
                setMessages(current => merge(current, rows)); setHistoryError("");
                if (initial.current) { setHasOlder(rows.length === pageSize); initial.current = false; }
                if (!document.hidden && rows.some(m => m.sender_id !== userId && !m.deleted_at && !m.read_at))
                    await supabaseBrowser.rpc("chat_direct_mark_read", { p_thread: thread.id });
            } catch { if (active) setHistoryError("Nachrichten konnten nicht geladen werden."); }
            finally {
                inFlight = false;
                if (active) setLoaded(true);
                if (active && again) { again = false; void refresh(); }
            }
        }
        void refresh();
        const changes = supabaseBrowser.channel("direct-history:" + thread.id)
            .on("postgres_changes", { event: "*", schema: "public", table: "chat_direct_messages", filter: "thread_id=eq." + thread.id },
                change => {
                    const row = change.new as Partial<Message>;
                    if (active && typeof row.id === "string" && typeof row.content === "string" &&
                        typeof row.sender_id === "string" && typeof row.created_at === "string" && typeof row.has_photo === "boolean") {
                        setMessages(current => merge(current, [row as Message]));
                    }
                    void refresh();
                }).subscribe();
        const timer = setInterval(refresh, 5000);
        document.addEventListener("visibilitychange", refresh);
        return () => { active = false; clearInterval(timer); document.removeEventListener("visibilitychange", refresh); void supabaseBrowser.removeChannel(changes); };
    }, [thread.id, userId, revision]);
    useEffect(() => {
        if (nearEnd.current && viewport.current) viewport.current.scrollTop = viewport.current.scrollHeight;
    }, [messages.at(-1)?.id, timeline.at(-1)?.key]);
    const openProfile = async () => {
        setSendError("");
        const { data, error } = await supabaseBrowser.rpc("chat_direct_profile", { p_thread: thread.id });
        if (error || !data?.[0]) { setSendError("Profil konnte nicht geladen werden."); return; }
        setProfile({ ...data[0], id: data[0].profile_id }); setShowProfile(true);
    };
    const loadOlder = useCallback(async () => {
        const first = messages[0];
        if (!first || olderBusy) return;
        setOlderBusy(true);
        const box = viewport.current;
        try {
            const { data, error } = await supabaseBrowser.from("chat_direct_messages").select(columns)
                .eq("thread_id", thread.id).or(`created_at.lt.${first.created_at},and(created_at.eq.${first.created_at},id.lt.${first.id})`)
                .order("created_at", { ascending: false }).order("id", { ascending: false }).limit(pageSize);
            if (error) throw error;
            const prev = box?.scrollHeight ?? 0;
            setHasOlder((data ?? []).length === pageSize); setMessages(current => merge(current, data ?? []));
            requestAnimationFrame(() => { if (box) box.scrollTop += box.scrollHeight - prev; });
        } catch { setHistoryError("Ältere Nachrichten konnten nicht geladen werden."); }
        finally { setOlderBusy(false); }
    }, [messages, olderBusy, thread.id]);
    async function send() {
        const content = draft.trim(), jpeg = attachment.photo?.jpeg;
        if (sending.current || !canWrite || attachment.preparing || (!content && !jpeg)) return;
        if (content.length > (jpeg ? 1198 : 1200)) { setSendError("Kürze die Nachricht vor dem Senden."); return; }
        if (!request.current || request.current.draft !== content || request.current.photo !== jpeg)
            request.current = { draft: content, photo: jpeg, nonce: crypto.randomUUID() };
        sending.current = true; setPending(true); setSendError(""); stopTyping();
        try {
            const result = await supabaseBrowser.rpc("chat_direct_send", { p_thread: thread.id, p_client_nonce: request.current.nonce,
                p_content: content, p_jpeg: jpeg ?? null });
            if (result.error || !result.data?.message?.id) throw Error();
            request.current = null; nearEnd.current = true; setMessages(current => merge(current, [result.data.message]));
            setDraft(""); void attachment.select();
        } catch { setSendError("Nachricht konnte nicht gesendet werden. Du kannst sie erneut senden."); }
        finally { sending.current = false; setPending(false); }
    }
    return <main className={styles.chat}>
        <header><button type="button" className={styles.icon} onClick={onBack} aria-label="Zurück zu Kontakten"><ArrowLeft size={20}/></button>
            <button type="button" className={styles.person} onClick={() => void openProfile()}>{thread.name}</button>
            {canWrite && <ChatCallButton conversationId={thread.id}/>}
        </header>
        <details className={styles.contactDetails}><summary>Kontaktinfo</summary><ContactToggle thread={thread.id} partner={thread.person}/></details>
        <div className={styles.history} ref={viewport} onScroll={e => { const el = e.currentTarget; nearEnd.current = el.scrollHeight - el.scrollTop - el.clientHeight < 72; }}>
            {historyError && <p role="alert">{historyError} <button onClick={() => retry(i => i+1)}>Erneut laden</button></p>}
            {hasOlder && <button className={styles.toggle} disabled={olderBusy} onClick={() => void loadOlder()}>Ältere Nachrichten laden</button>}
            {callHistory.older && <button className={styles.toggle} onClick={callHistory.loadOlder}>Ältere Anrufe laden</button>}
            {callHistory.error && <button className={styles.toggle} onClick={callHistory.refresh}>Anrufverlauf erneut laden</button>}
            {!timeline.length && !historyError && <p className={styles.empty}>{loaded ? "Noch keine Nachrichten" : "Nachrichten werden geladen …"}</p>}
            {timeline.map(({entry:m,event,key,at}, i) => <div key={key}>
                {(!i || new Date(timeline[i-1].at).toDateString() !== new Date(at).toDateString()) && <p className={styles.day}>{new Date(at).toLocaleDateString("de-DE", { dateStyle: "long" })}</p>}
                {event && !m?.deleted_at ? <ChatCallEvent item={event} thread={thread.id} writable={canWrite} refresh={callHistory.refresh} observedAt={callHistory.observedAt}/> : m && <div className={styles.row} data-own={m.sender_id === userId}><div className={styles.bubble}>
                    {!m.deleted_at && m.has_photo && <ChatPhoto id={m.id} direct/>}
                    {m.deleted_at ? "Nachricht gelöscht" : m.has_photo ? photoCaption(m.content) : meetingInvitation(m.content) ? <a href={meetingInvitation(m.content)}>Zum Anruf beitreten</a> : m.content}
                </div><small>{new Date(m.created_at).toLocaleTimeString("de-DE", { hour:"2-digit", minute:"2-digit" })}{m.sender_id === userId && m.read_at ? " · Gelesen" : ""}</small></div>}
            </div>)}
        </div>
        <footer>
            {sendError && <p role="alert" className={styles.error}>{sendError}</p>}
            {canWrite ? <>
                <div aria-live="polite" className={styles.typing}>{partnerTyping && <><span className="activity-typing-dots" aria-hidden="true"><i/><i/><i/></span>{thread.name} tippt …</>}</div>
                <PhotoPreview value={attachment} disabled={pending}/>
                <div className={styles.composer}><PhotoPicker thread={thread.id} onPlanned={callHistory.refresh} onSelect={attachment.select} disabled={pending || attachment.preparing}/>
                    <textarea aria-label="Nachricht" placeholder={attachment.photo ? "Bildunterschrift …" : "Nachricht schreiben …"}
                        value={draft} rows={1} maxLength={attachment.photo ? 1198 : 1200} disabled={pending}
                        onChange={e => { setDraft(e.target.value); noteTyping(e.target.value); }} onBlur={stopTyping}
                        onKeyDown={e => { if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); void send(); } }}/>
                    <button className={styles.send} type="button" aria-label="Senden" disabled={pending || attachment.preparing || (!draft.trim() && !attachment.photo)} onClick={() => void send()}><Send size={18}/></button>
                </div></> : loaded && !historyError && <p>Chat geschlossen</p>}
        </footer>
        <UserProfileModal profile={profile} chat={{ id: thread.id, owner: userId, kind: "direct" }} isOpen={showProfile} onClose={() => setShowProfile(false)}/>
    </main>;
}
