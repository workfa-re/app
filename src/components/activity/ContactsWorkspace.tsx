"use client";
import { meetingInvitation } from "./ChatCallHistory";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { contactsPath, directThreadHref } from "@/components/notifications/notificationRouting";
import { useCallback, useEffect, useRef, useState, useTransition } from "react";
import { ArrowLeft, ChevronRight, MessageCircle, UsersRound } from "lucide-react";
import { supabaseBrowser } from "@/lib/supabaseClient";
import { ProfileAvatar } from "@/components/profile/ProfileAvatar";
import { DirectConversation } from "./DirectConversation";
import styles from "./ContactChat.module.css";

type Contact = { profile_id: string; full_name: string | null; company_name: string | null; avatar_url: string | null };
type InboxItem = Contact & { thread_id: string; preview: string; unread: number };
export type OpenThread = { id: string; person: string; name: string };
const name = (c: Contact) => c.company_name || c.full_name || "Kontakt";

function Avatar({ contact }: { contact: Contact }) {
    return <ProfileAvatar url={contact.avatar_url} name={name(contact)} className={styles.avatar}/>;
}

export function ContactsWorkspace({ userId, selected, unavailable }: { userId: string; selected: OpenThread | null; unavailable: boolean }) {
    const router = useRouter();
    const [opening, startNavigation] = useTransition();
    const [contacts, setContacts] = useState<Contact[]>([]);
    const [inbox, setInbox] = useState<InboxItem[]>([]);
    const [loading, setLoading] = useState(true);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState("");
    const [revision, retry] = useState(0);
    const request = useRef(0);
    useEffect(() => {
        if (selected) return;
        let active = true;
        let inFlight = false;
        async function refresh() {
            if (!active || inFlight || document.hidden) return;
            inFlight = true;
            try {
                const [people, conversations] = await Promise.all([supabaseBrowser.rpc("chat_contacts"), supabaseBrowser.rpc("chat_direct_inbox")]);
                if (!active) return;
                if (people.error || conversations.error) throw Error();
                setContacts(people.data ?? []); setInbox(conversations.data ?? []); setError("");
            } catch { if (active) setError("Deine Kontakte konnten nicht geladen werden."); }
            finally { inFlight = false; if (active) setLoading(false); }
        }
        void refresh();
        const timer = setInterval(refresh, 8000);
        document.addEventListener("visibilitychange", refresh);
        return () => { active = false; clearInterval(timer); document.removeEventListener("visibilitychange", refresh); };
    }, [userId, revision, selected]);
    const back = useCallback(() => router.replace(contactsPath, { scroll: false }), [router]);
    useEffect(() => () => { request.current++; }, []);
    async function open(contact: Contact, thread?: string) {
        if (busy || opening) return;
        const navigate = (id: string) => startNavigation(() => router.push(directThreadHref(id), { scroll: false }));
        if (thread) { navigate(thread); return; }
        const ticket = ++request.current;
        setBusy(true); setError("");
        try {
            const result = await supabaseBrowser.rpc("chat_open_direct", { p_contact: contact.profile_id });
            if (ticket !== request.current) return;
            if (result.error || !result.data) throw Error();
            navigate(result.data);
        } catch { if (ticket === request.current) setError("Dieser Chat konnte nicht geöffnet werden."); }
        finally { if (ticket === request.current) setBusy(false); }
    }

    if (selected) return <DirectConversation key={selected.id} thread={selected} userId={userId} onBack={back}/>;
    return <main className={styles.page}>
        <Link className={styles.back} href="/app-home/activities"><ArrowLeft size={17}/>Nachrichten</Link>
        <h1>Meine Kontakte</h1>
        {unavailable && <p role="status">Dieser Chat ist für dein Konto nicht verfügbar.</p>}
        {error && <div role="alert" className={styles.error}>{error} <button type="button" onClick={() => retry(i => i + 1)}>Erneut versuchen</button></div>}
        {loading ? <p role="status">Kontakte werden geladen …</p> : <>
            {inbox.length > 0 && <section><h2><MessageCircle size={18}/>Direktnachrichten</h2>
                <ul className={styles.list}>{inbox.map(c => <li key={c.thread_id}><button disabled={busy || opening} onClick={() => void open(c, c.thread_id)}>
                    <Avatar contact={c}/><span><strong>{name(c)}</strong><small>{meetingInvitation(c.preview) ? "Zum Anruf beitreten" : c.preview}</small></span>
                    {c.unread > 0 ? <b className={styles.unread} aria-label={c.unread + " ungelesen"}>{c.unread}</b> : <ChevronRight size={17}/>}
                </button></li>)}</ul></section>}
            <section><h2><UsersRound size={18}/>Gespeichert</h2>
                {contacts.length > 0 ? <ul className={styles.list}>{contacts.map(c => <li key={c.profile_id}><button disabled={busy || opening} onClick={() => void open(c)}>
                    <Avatar contact={c}/><span><strong>{name(c)}</strong></span><ChevronRight size={17}/>
                </button></li>)}</ul> : !error && <p>Öffne in einem Jobchat die Kontaktinfo und wähle „Kontakt speichern“.</p>}
            </section>
        </>}
    </main>;
}
