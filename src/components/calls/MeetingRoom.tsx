"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { Camera, CameraOff, Check, Copy, DoorOpen, Maximize, Mic, MicOff, MonitorUp, PhoneOff, Share2, Users, X } from "lucide-react";
import { ConnectionState, Track } from "livekit-client";
import { LiveKitRoom, ParticipantTile, RoomAudioRenderer, StartAudio, useConnectionState, useLocalParticipant, useParticipants, useTracks } from "@livekit/components-react";
import "@livekit/components-styles";
import { supabaseBrowser } from "@/lib/supabaseClient";
import styles from "./MeetingRoom.module.css";

type Member = { id: string; name: string; removable: boolean };
type Meeting = { canManage: boolean; members: Member[] };
type Access = { serverUrl: string; token: string };
type Contact = { profile_id: string; full_name: string | null; company_name: string | null };
async function request<T>(meetingId: string, action: string, fields: Record<string, string> = {}): Promise<T> {
    const result = await fetch("/api/chat/meetings", { method: "POST", cache: "no-store",
        headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action, meetingId, ...fields }) });
    const data = await result.json().catch(() => null);
    if (!result.ok || !data) throw new Error(data?.error || "Der Meetingraum ist gerade nicht erreichbar.");
    return data as T;
}

function MediaStage({ leave }: {leave: () => void}) {
    const tracks = useTracks([{ source: Track.Source.Camera, withPlaceholder: true }, { source: Track.Source.ScreenShare, withPlaceholder: false }]);
    const people = useParticipants();
    const status = useConnectionState();
    const { localParticipant, isMicrophoneEnabled, isCameraEnabled, isScreenShareEnabled } = useLocalParticipant();
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState("");
    const [canShare, setCanShare] = useState(false);
    useEffect(() => { setCanShare(typeof navigator.mediaDevices?.getDisplayMedia === "function"); }, []);
    async function toggle(source: "mic" | "camera" | "screen") {
        if (busy) return;
        setBusy(true); setError("");
        try {
            if (source === "mic") await localParticipant.setMicrophoneEnabled(!isMicrophoneEnabled);
            if (source === "camera") await localParticipant.setCameraEnabled(!isCameraEnabled);
            if (source === "screen") await localParticipant.setScreenShareEnabled(!isScreenShareEnabled);
        } catch { setError(source === "screen" ? "Dein Bildschirm wird nicht geteilt. Prüfe die Freigabe im Browser." : "Prüfe die Gerätefreigabe in deinem Browser."); }
        finally { setBusy(false); }
    }
    const sharing = tracks.filter(t => t.source === Track.Source.ScreenShare);
    const cameras = tracks.filter(t => t.source === Track.Source.Camera);
    return <>
        <div className={styles.stageStatus} role="status">{status === ConnectionState.Connected ? people.length + (people.length === 1 ? " Gerät im Raum" : " Geräte im Raum") : status === ConnectionState.Connecting ? "Verbindung wird aufgebaut …" : "Verbindung wird wiederhergestellt …"}</div>
        <div className={styles.tiles} data-sharing={sharing.length > 0} data-solo={tracks.length === 1}>
            {sharing.map(t => <ParticipantTile className={styles.share} key={t.participant.identity + "-screen"} trackRef={t} />)}
            {cameras.map(t => <ParticipantTile key={t.participant.identity} trackRef={t} />)}
        </div>
        <RoomAudioRenderer /><StartAudio label="Ton wiedergeben" />
        {error && <p role="alert" className={styles.notice}>{error}</p>}
        <div className={styles.controls}>
            <button disabled={busy} aria-pressed={isMicrophoneEnabled} onClick={() => void toggle("mic")}>{isMicrophoneEnabled ? <Mic/> : <MicOff/>} Mikrofon</button>
            <button disabled={busy} aria-pressed={isCameraEnabled} onClick={() => void toggle("camera")}>{isCameraEnabled ? <Camera/> : <CameraOff/>} Kamera</button>
            {canShare && <button disabled={busy} aria-pressed={isScreenShareEnabled} onClick={() => void toggle("screen")}><MonitorUp/>{isScreenShareEnabled ? "Freigabe stoppen" : "Bildschirm teilen"}</button>}
            <button className={styles.hangup} onClick={leave}><PhoneOff/> Verlassen</button>
        </div>
    </>;
}

export function MeetingRoom({ id }: {id: string}) {
    const room = useRef<HTMLElement>(null);
    const device = useRef<string>("");
    const [info, setInfo] = useState<Meeting | null>(null);
    const [access, setAccess] = useState<Access | null>(null);
    const [contacts, setContacts] = useState<Contact[] | null>(null);
    const [selected, setSelected] = useState("");
    const [panel, setPanel] = useState(false);
    const [confirmEnd, setConfirmEnd] = useState(false);
    const [ended, setEnded] = useState(false);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState("");
    const [copied, setCopied] = useState(false);
    const [copyManually, setCopyManually] = useState(false);
    const [canShareLink, setCanShareLink] = useState(false);
    useEffect(() => { setCanShareLink(typeof navigator.share === "function"); }, []);
    const [retry, setRetry] = useState(0);
    useEffect(() => {
        let active = true;
        request<Meeting>(id, "resolve").then(data => { if (active) setInfo(data); })
            .catch(e => { if (active) setError(e.message); });
        return () => { active = false; };
    }, [id, retry]);
    useEffect(() => {
        if (!panel || !info?.canManage) return;
        let active = true;
        void supabaseBrowser.rpc("chat_contacts").then(({data, error}) => {
            if (active && !error) setContacts(data ?? []);
            if (active && error) setError("Deine Kontakte konnten nicht geladen werden.");
        });
        return () => { active = false; };
    }, [panel, info?.canManage]);
    const leave = useCallback(() => { setAccess(null); setPanel(false); }, []);
    async function join() {
        if (busy) return;
        setError(""); setBusy(true);
        try {
            device.current ||= crypto.randomUUID();
            setAccess(await request<Access>(id, "join", { deviceId: device.current }));
        } catch (e) { setError(e instanceof Error ? e.message : "Beitritt fehlgeschlagen."); }
        finally { setBusy(false); }
    }
    async function manage(action: "invite" | "revoke" | "close", contactId?: string) {
        setBusy(true); setError("");
        try {
            const updated = await request<Meeting>(id, action, contactId ? {contactId} : {});
            if (action === "close") { leave(); setEnded(true); }
            else { setInfo(updated); setSelected(""); }
        } catch (e) { setError(e instanceof Error ? e.message : "Die Änderung konnte nicht gespeichert werden."); }
        finally { setBusy(false); }
    }
    async function copy() {
        try { await navigator.clipboard.writeText(window.location.href); setCopied(true); setCopyManually(false); }
        catch { setCopyManually(true); }
    }
    function openPanel() {
        setPanel(!panel);
        if (!panel) void request<Meeting>(id, "resolve").then(setInfo).catch(e => setError(e.message));
    }
    return <section className={styles.room} ref={room} aria-label="JobBridge Meeting" data-lk-theme="default">
        <header className={styles.header}><div><span className={styles.brand}>JobBridge</span><h1>Meeting</h1></div>
            <div className={styles.tools}>
                {info && !ended && <button aria-expanded={panel} onClick={openPanel}><Users/><span>Zugang</span></button>}
                <button aria-label="Vollbild umschalten" onClick={async () => { try { if (document.fullscreenElement) await document.exitFullscreen(); else if (room.current?.requestFullscreen) await room.current.requestFullscreen(); else setError("Dein Browser zeigt das Meeting bereits in der größtmöglichen Ansicht."); } catch { setError("Vollbild ist in diesem Browser nicht verfügbar."); } }}><Maximize/></button>
            </div>
        </header>
        {error && <p className={styles.notice} role="alert">{error}</p>}
        <div className={styles.workspace}>
            <div className={styles.main}>
                {access ? <LiveKitRoom className={styles.media} serverUrl={access.serverUrl} token={access.token}
                    audio={false} video={false} options={{adaptiveStream:true, dynacast:true}}
                    onDisconnected={() => { leave(); setError("Die Verbindung zum Meeting wurde beendet."); }}
                    onError={() => setError("Verbindung unterbrochen. Prüfe deinen Internetzugang.")}>
                    <MediaStage leave={leave}/>
                </LiveKitRoom> :
                    <div className={styles.lobby}><div className={styles.lobbyIcon}><Users strokeWidth={1.5}/></div>
                        <h2>{ended ? "Meeting beendet" : info ? "Bereit zum Beitreten?" : error ? "Raum nicht verfügbar" : "Meeting wird geöffnet …"}</h2>
                        {info && !ended && <><p>Mikrofon und Kamera sind beim Beitritt ausgeschaltet. Du kannst sie im Raum aktivieren.</p>
                            <button className={styles.primary} onClick={() => void join()} disabled={busy}><DoorOpen/>{busy ? "Verbinden …" : "Meeting beitreten"}</button></>}
                        {!ended && error && !info && <button onClick={() => { setError(""); setRetry(retry + 1); }}>Erneut versuchen</button>}
                        <Link className={styles.back} href="/app-home/activities">Zurück zu den Chats</Link>
                    </div>}
            </div>
            {panel && info && !ended && <aside className={styles.panel} aria-label="Meetingzugang">
                <div className={styles.panelTitle}><h2>Meetingzugang</h2><button aria-label="Zugang schließen" onClick={() => setPanel(false)}><X/></button></div>
                <p>Der Link funktioniert für eingeladene Kontakte und für deine weiteren angemeldeten Geräte.</p>
                {canShareLink && <button className={styles.shareLink} onClick={async () => {
                    try { await navigator.share({ title: "JobBridge Meeting", url: window.location.href }); }
                    catch (e) { if (!(e instanceof DOMException && e.name === "AbortError")) await copy(); }
                }}><Share2/>Link teilen</button>}
                <button onClick={() => void copy()}>{copied ? <Check/> : <Copy/>}{copied ? "Link kopiert" : "Link kopieren"}</button>
                {copyManually && <input readOnly aria-label="Meetinglink" value={window.location.href} onFocus={e => e.currentTarget.select()}/>}
                <h3>Zugangsberechtigt</h3><ul>{info.members.map(m => <li key={m.id}><span>{m.name}</span>{info.canManage && m.removable && <button disabled={busy} aria-label={m.name + " entfernen"} onClick={() => void manage("revoke", m.id)}><X/></button>}</li>)}</ul>
                {info.canManage && <><label htmlFor="meeting-contact">Kontakt einladen</label><select id="meeting-contact" value={selected} onChange={e => setSelected(e.target.value)}>
                    <option value="">{contacts === null ? "Kontakte werden geladen …" : "Kontakt auswählen"}</option>
                    {(contacts ?? []).filter(c => !info.members.some(m => m.id === c.profile_id)).map(c => <option key={c.profile_id} value={c.profile_id}>{c.company_name || c.full_name || "Kontakt"}</option>)}
                </select><button disabled={busy || !selected} onClick={() => void manage("invite", selected)}>Zugang freigeben</button>
                <div className={styles.end}>{confirmEnd ? <><p>Verbindung für alle Geräte beenden?</p><button disabled={busy} onClick={() => void manage("close")}>Für alle beenden</button><button onClick={() => setConfirmEnd(false)}>Abbrechen</button></> :
                    <button onClick={() => setConfirmEnd(true)}>Meeting beenden</button>}</div></>}
            </aside>}
        </div>
    </section>;
}
