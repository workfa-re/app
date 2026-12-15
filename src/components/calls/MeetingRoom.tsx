"use client";
import { canonicalAppOrigin } from "@/lib/app-origin";

import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import Link from "next/link";
import { ArrowDownLeft, ArrowUpRight, Camera, CameraOff, Check, ChevronDown, Copy, Ellipsis, ExternalLink, Maximize, Mic, MicOff, MonitorUp, Phone, PhoneOff, Share2, Users, X } from "lucide-react";
import { ConnectionState, Track } from "livekit-client";
import { LiveKitRoom, RoomAudioRenderer, StartAudio, VideoTrack, isTrackReference, useConnectionState, useLocalParticipant, useParticipants, useTracks } from "@livekit/components-react";
import { supabaseBrowser } from "@/lib/supabaseClient";
import { isSubject, subjects } from "@/lib/experts";
import styles from "./MeetingRoom.module.css";

type Member = { id: string; name: string; removable: boolean };
type Meeting = { expert?: boolean; subject?: string; canManage: boolean; canInvite: boolean; members: Member[] };
type Access = { serverUrl: string; token: string };
type Contact = { profile_id: string; full_name: string | null; company_name: string | null };
type RoomProps = { id: string; deviceId?: string; activeKind?: "audio" | "video"; partner?: string; originalEnded?: boolean; onLeave?: () => Promise<void> };
async function request<T>(meetingId: string, action: string, fields: Record<string, string> = {}): Promise<T> {
    const result = await fetch("/api/chat/meetings", { method: "POST", cache: "no-store",
        headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action, meetingId, ...fields }) });
    const data = await result.json().catch(() => null);
    if (!result.ok || !data) throw Error(data?.error || "Der Anruf ist gerade nicht erreichbar.");
    return data as T;
}

function CallButton({ label, children, pressed, disabled, danger, action }: { label: string; children: ReactNode; pressed?: boolean; disabled?: boolean; danger?: boolean; action: () => void }) {
    return <button type="button" className={danger ? styles.hangup : styles.control} aria-label={label} title={label} aria-pressed={pressed} disabled={disabled} onClick={action}>{children}</button>;
}

function initials(name: string) {
    return name.trim().split(/\s+/).slice(0, 2).map(word => word[0]).join("").toLocaleUpperCase();
}

function MediaStage({ originalEnded, partner, leave, menu, setMenu, children, onError }:
    { originalEnded: boolean; partner?: string; leave: () => void; menu: boolean; setMenu: (v: boolean) => void; children: ReactNode; onError: (message: string) => void }) {
    const tracks = useTracks([{ source: Track.Source.Camera, withPlaceholder: true }, { source: Track.Source.ScreenShare, withPlaceholder: false }]);
    const people = useParticipants();
    const status = useConnectionState();
    const { localParticipant, isMicrophoneEnabled, isCameraEnabled, isScreenShareEnabled } = useLocalParticipant();
    const [busy, setBusy] = useState(false);
    const [largeSelf, setLargeSelf] = useState(false);
    const canShare = typeof navigator !== "undefined" && typeof navigator.mediaDevices?.getDisplayMedia === "function";
    const connected = status === ConnectionState.Connected;
    const remoteCount = people.filter(p => !p.isLocal).length;
    useEffect(() => {
        if (!originalEnded || remoteCount > 0) return;
        const timer = setTimeout(leave, 1800);
        return () => clearTimeout(timer);
    }, [originalEnded, remoteCount, leave]);

    async function toggle(source: "mic" | "camera" | "screen") {
        if (busy) return;
        setBusy(true); onError("");
        try {
            if (source === "mic") await localParticipant.setMicrophoneEnabled(!isMicrophoneEnabled);
            if (source === "camera") await localParticipant.setCameraEnabled(!isCameraEnabled);
            if (source === "screen") { await localParticipant.setScreenShareEnabled(!isScreenShareEnabled); setMenu(false); }
        } catch { onError(source === "screen" ? "Dein Bildschirm wurde nicht freigegeben." : "Prüfe die Gerätefreigabe in deinem Browser."); }
        finally { setBusy(false); }
    }

    const stage = tracks.filter(t => t.source === Track.Source.ScreenShare || !t.participant.isLocal);
    const self = tracks.find(t => t.source === Track.Source.Camera && t.participant.isLocal);
    const sharing = stage.some(t => t.source === Track.Source.ScreenShare);
    return <>
        <div className={styles.stage} data-count={stage.length} data-sharing={sharing}>
            {stage.map(t => {
                const name = t.participant.name || "Teilnehmer";
                const screen = t.source === Track.Source.ScreenShare;
                return <div key={t.participant.identity + t.source} className={screen ? styles.screen : styles.person}>
                    {isTrackReference(t) && !t.publication.isMuted ? <VideoTrack trackRef={t} aria-label={screen ? "Geteilter Bildschirm von " + name : "Video von " + name} /> :
                        <div className={styles.portrait}><span>{initials(name)}</span><strong>{name}</strong></div>}
                    {(screen || stage.length > 1) && <span className={styles.caption}>{screen ? "Bildschirm · " : ""}{name}</span>}
                </div>;
            })}
            {!stage.length && <div className={styles.portrait}><span>{partner ? initials(partner) : <Phone/>}</span><strong>{partner || "Du bist im Anruf"}</strong>
                <small role="status">{connected ? "Warten auf weitere Teilnehmer …" : "Verbindung wird aufgebaut …"}</small></div>}
        </div>
        {self && isTrackReference(self) && isCameraEnabled && <button className={styles.self} data-large={largeSelf} aria-pressed={largeSelf}
            aria-label={largeSelf ? "Eigenes Bild verkleinern" : "Eigenes Bild vergrößern"} onClick={() => setLargeSelf(!largeSelf)}>
            <VideoTrack trackRef={self} muted/><span>{largeSelf ? <ArrowDownLeft/> : <ArrowUpRight/>} Du</span></button>}
        <RoomAudioRenderer/><StartAudio className={styles.play} label="Ton wiedergeben"/>
        <div className={styles.controls}>
            <CallButton label="Kamera" pressed={isCameraEnabled} disabled={!connected || busy} action={() => void toggle("camera")}>{isCameraEnabled ? <Camera/> : <CameraOff/>}</CallButton>
            <CallButton label="Mikrofon" pressed={isMicrophoneEnabled} disabled={!connected || busy} action={() => void toggle("mic")}>{isMicrophoneEnabled ? <Mic/> : <MicOff/>}</CallButton>
            <CallButton label="Weitere Optionen" pressed={menu} action={() => setMenu(!menu)}><Ellipsis/></CallButton>
            <CallButton label="Auflegen" danger action={leave}><PhoneOff/></CallButton>
        </div>
        {menu && <aside className={styles.menu} aria-label="Anrufoptionen">
            <div className={styles.panelTitle}><strong>Anrufoptionen</strong><CallButton label="Optionen schließen" action={() => setMenu(false)}><X/></CallButton></div>
            {canShare && <button aria-pressed={isScreenShareEnabled} disabled={!connected || busy} onClick={() => void toggle("screen")}><MonitorUp/>{isScreenShareEnabled ? "Freigabe stoppen" : "Bildschirm teilen"}</button>}
            {children}
        </aside>}
    </>;
}

export function MeetingRoom({ id, deviceId, activeKind, partner, originalEnded = false, onLeave }: RoomProps) {
    const room = useRef<HTMLElement>(null);
    const device = useRef(deviceId ?? "");
    const [info, setInfo] = useState<Meeting | null>(null);
    const [access, setAccess] = useState<Access | null>(null);
    const [contacts, setContacts] = useState<Contact[] | null>(null);
    const [selected, setSelected] = useState("");
    const [menu, setMenu] = useState(false);
    const [invite, setInvite] = useState(false);
    const [confirmEnd, setConfirmEnd] = useState(false);
    const [ended, setEnded] = useState(false);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState("");
    const [copied, setCopied] = useState(false);
    const [manualCopy, setManualCopy] = useState(false);
    const [minimized, setMinimized] = useState(false);
    const [retry, setRetry] = useState(0);
    const [joined, setJoined] = useState(Boolean(activeKind));
    const [shared, setShared] = useState("");
    const linkPath = "/app-home/meeting/" + id;
    const href = typeof window !== "undefined" ? new URL(linkPath, canonicalAppOrigin(window.location.origin)).href : linkPath;
    useEffect(() => {
        let alive = true;
        request<Meeting>(id, "resolve").then(data => { if (alive) setInfo(data); })
            .catch(e => { if (alive) setError(e.message); });
        return () => { alive = false; };
    }, [id, retry]);
    const available = info !== null;
    useEffect(() => {
        if (!joined || !available || ended) return;
        let alive = true;
        device.current ||= crypto.randomUUID();
        request<Access>(id, "join", { deviceId: device.current }).then(data => { if (alive) setAccess(data); })
            .catch(e => { if (alive) setError(e.message); });
        return () => { alive = false; };
        // Changing membership must never replace a connected device's token or restart its microphone.
    }, [id, joined, available, ended, retry]);
    useEffect(() => {
        if (!invite || !info?.canInvite) return;
        let alive = true;
        void supabaseBrowser.rpc("chat_contacts").then(({data, error}) => {
            if (alive && !error) setContacts(data ?? []);
            if (alive && error) setError("Deine Kontakte konnten nicht geladen werden.");
        });
        return () => { alive = false; };
    }, [invite, info?.canInvite]);
    const leaving = useRef(false);
    const leave = useCallback(async () => {
        if (leaving.current) return;
        leaving.current = true;
        try { await onLeave?.(); setAccess(null); setEnded(true); setMenu(false); setMinimized(false); }
        catch (e) { setError(e instanceof Error ? e.message : "Auflegen fehlgeschlagen."); }
        finally { leaving.current = false; }
    }, [onLeave]);
    async function manage(action: "invite" | "revoke" | "close", contactId?: string) {
        setBusy(true); setError(""); setShared("");
        try {
            const updated = await request<Meeting>(id, action, contactId ? {contactId} : {});
            if (action === "close") await leave();
            else { setInfo(updated); setSelected(""); if (action === "invite") setShared("Einladung im Chat gesendet."); }
        } catch (e) { setError(e instanceof Error ? e.message : "Die Änderung konnte nicht gespeichert werden."); }
        finally { setBusy(false); }
    }
    async function copy() {
        try { await navigator.clipboard.writeText(href); setCopied(true); setManualCopy(false); }
        catch { setManualCopy(true); }
    }
    const display = info?.expert && isSubject(info.subject) ? "Fachgespräch · " + subjects[info.subject] : partner || info?.members.filter(m => !m.removable).map(m => m.name).join(" & ") || "JobBridge-Anruf";
    const ready = Boolean(info) && !ended;
    const nativeAppleDevice = typeof navigator !== "undefined" && (/iPhone|iPad|iPod/.test(navigator.userAgent) ||
        (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1));
    return <section ref={room} className={styles.room} data-minimized={minimized} role="region" aria-label="JobBridge-Anruf" onKeyDown={e => {
        if (e.key === "Escape") { if (invite) setInvite(false); else setMenu(false); }
    }}>
        {minimized && <button className={styles.strip} onClick={() => setMinimized(false)}><Phone/>{display}<span>Anruf öffnen</span></button>}
        <div className={styles.canvas} inert={minimized}>
            <header className={styles.header}>
                <div className={styles.contact}><Phone/><div><strong>{display}</strong><small>{access ? "JobBridge-Anruf" : ended ? "Beendet" : "JobBridge"}</small></div></div>
                <div className={styles.headerTools}>
                    {activeKind && <CallButton label="Anruf verkleinern" action={() => { setMenu(false); setMinimized(true); }}><ChevronDown/></CallButton>}
                    <CallButton label="Vollbild umschalten" action={async () => { try { if (document.fullscreenElement) await document.exitFullscreen(); else if (room.current?.requestFullscreen) await room.current.requestFullscreen(); else setError("Vollbild ist in diesem Browser nicht verfügbar."); } catch { setError("Vollbild ist in diesem Browser nicht verfügbar."); } }}><Maximize/></CallButton>
                </div>
            </header>
            {error && <div className={styles.notice} role="alert">{error}<button onClick={() => setError("")} aria-label="Hinweis schließen"><X/></button></div>}
            {access ? <LiveKitRoom className={styles.media} serverUrl={access.serverUrl} token={access.token}
                audio={Boolean(activeKind)} video={activeKind === "video"} options={{adaptiveStream:true, dynacast:true}}
                onDisconnected={() => { if (!leaving.current) void leave(); }}
                onError={() => setError("Die Geräteverbindung wurde unterbrochen. Prüfe deinen Zugriff auf Mikrofon und Kamera.")}>
                <MediaStage originalEnded={originalEnded} partner={partner} leave={leave} menu={menu} setMenu={setMenu} onError={setError}>
                    {info?.expert ? <small>Privates Fachgespräch mit dem JobBridge-Team</small> : <>
                    <button onClick={() => { setInvite(!invite); setShared(""); }} aria-expanded={invite}><Users/>Teilnehmer und Einladungen</button>
                    {invite && info && <div className={styles.people}>
                        <ul>{info.members.map(m => <li key={m.id}>{m.name}{info.canManage && m.removable && <button aria-label={m.name+" entfernen"} disabled={busy} onClick={() => void manage("revoke",m.id)}><X/></button>}</li>)}</ul>
                        {info.canInvite && <><label htmlFor="meeting-contact">Kontakt einladen</label><select id="meeting-contact" value={selected} onChange={e => setSelected(e.target.value)}>
                            <option value="">{contacts === null ? "Kontakte werden geladen …" : "Kontakt auswählen"}</option>
                            {(contacts ?? []).filter(c => !info.members.some(m => m.id === c.profile_id)).map(c => <option key={c.profile_id} value={c.profile_id}>{c.company_name || c.full_name || "Kontakt"}</option>)}
                        </select><button disabled={busy || !selected} onClick={() => void manage("invite",selected)}>Einladung senden</button></>}
                        {shared && <small role="status">{shared}</small>}
                    </div>}
                    <button onClick={async () => { if (typeof navigator.share === "function") { try { await navigator.share({title:"JobBridge-Anruf", url:href}); } catch (e) { if ((e as Error).name !== "AbortError") await copy(); } } else await copy(); }}>{copied ? <Check/> : <Share2/>}{copied ? "Link kopiert" : "Anruflink teilen"}</button>
                    {manualCopy && <label className={styles.linkField}><Copy/>Link<input readOnly value={href} onFocus={e => e.currentTarget.select()}/></label>}
                    <a href={linkPath} target="_blank" rel="noopener noreferrer"><ExternalLink/>In neuem Tab öffnen</a></>}
                    {info?.canManage && (confirmEnd ? <div className={styles.confirm}><span>Für alle beenden?</span><button disabled={busy} onClick={() => void manage("close")}>Beenden</button><button onClick={() => setConfirmEnd(false)}>Abbrechen</button></div> :
                        <button onClick={() => setConfirmEnd(true)}><PhoneOff/>Für alle beenden</button>)}
                </MediaStage>
            </LiveKitRoom> :
                <div className={styles.entry}>
                    <div className={styles.portrait}><span><Phone/></span><strong>{ended ? "Anruf beendet" : ready ? display : error ? "Anruf nicht verfügbar" : "Anruf wird geöffnet …"}</strong></div>
                    {ready && !joined && <><p>Mikrofon und Kamera sind auf diesem Gerät zunächst aus.</p><button className={styles.join} onClick={() => setJoined(true)}><Phone/>Beitreten</button>
                        {!info?.expert && nativeAppleDevice && <a className={styles.back} href={"jobbridge://meeting/" + id}>In der JobBridge-App öffnen</a>}</>}
                    {ready && joined && !error && <p role="status">Verbindung wird aufgebaut …</p>}
                    {error && !ended && <button className={styles.join} onClick={() => { setError(""); setRetry(retry+1); }}>Erneut versuchen</button>}
                    {activeKind && !ended ? <CallButton label="Auflegen" danger action={() => void leave()}><PhoneOff/></CallButton> :
                        info?.expert ? <Link className={styles.back} href="/app-home/profile/experts">Zum Expertenbereich</Link> :
                        <Link className={styles.back} href="/app-home/activities">Zu den Chats</Link>}
                </div>}
        </div>
    </section>;
}
