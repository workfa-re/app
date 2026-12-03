"use client";

import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { Mic, MicOff, Phone, PhoneOff, Video, VideoOff, MonitorUp } from "lucide-react";
import { supabaseBrowser as db } from "@/lib/supabaseClient";
import type { Database } from "@/lib/types/supabase";
import { JobBridgeMedia } from "@/lib/calls/media.mjs";
import dynamic from "next/dynamic";
import css from "./ChatCalls.module.css";

type Call = Database["public"]["Functions"]["chat_rtc_current"]["Returns"][number];
type Kind = "audio" | "video";
type Dial = (conversationId: string, kind: Kind) => void;
type Shared = { callId: string; meetingId: string; partner: string; kind: Kind };
const SharedRoom = dynamic(() => import("./MeetingRoom").then(module => module.MeetingRoom), { ssr: false });
const Controls = createContext<{ open: Dial; busy: boolean } | null>(null);
const noDial: Dial = () => {};

export function useChatDial(): Dial { return useContext(Controls)?.open ?? noDial; }

export function ChatCallButton({ conversationId }: { conversationId: string }) {
    const controls = useContext(Controls);
    const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
    const held = useRef(false);
    const [videoChoice, setVideoChoice] = useState(false);
    const clear = () => { if (timer.current) clearTimeout(timer.current); timer.current = null; };
    useEffect(() => clear, []);
    if (!controls) return null;
    return <span className={css.dialWrap}>
        <button type="button" className={css.dial} aria-label="Sprachanruf starten" title="Anrufen · Für Video gedrückt halten"
            disabled={controls.busy} aria-haspopup="menu" aria-expanded={videoChoice}
            onPointerDown={event => {
                if (event.button !== 0) return;
                clear(); held.current = false;
                timer.current = setTimeout(() => { held.current = true; setVideoChoice(true); }, 450);
            }} onPointerUp={clear} onPointerCancel={clear} onPointerLeave={clear}
            onContextMenu={event => { event.preventDefault(); clear(); held.current = true; setVideoChoice(true); }}
            onKeyDown={event => { if (event.key === "ArrowDown" || event.key === "ContextMenu") { event.preventDefault(); setVideoChoice(true); } }}
            onClick={() => { if (!held.current && !videoChoice) controls.open(conversationId, "audio"); held.current = false; }}>
            <Phone size={19} aria-hidden />
        </button>
        {videoChoice && <div role="menu" className={css.dialMenu} onKeyDown={e => { if (e.key === "Escape") setVideoChoice(false); }}>
            <button type="button" role="menuitem" autoFocus onClick={() => { setVideoChoice(false); controls.open(conversationId, "video"); }}><Video size={18}/> Videoanruf</button>
            <button type="button" role="menuitem" onClick={() => setVideoChoice(false)}>Abbrechen</button>
        </div>}
    </span>;
}

async function update(call: string, device: string, action: string, sdp?: string) {
    const { error } = await db.rpc("chat_rtc_update", { p_call: call, p_device: device, p_action: action, ...(sdp && { p_sdp: sdp }) });
    if (error) throw Error(error.message);
}

type Visual = "off" | "camera" | "screen";

function Media({ call, device, fail }: { call: Call; device: string; fail: (id: string, message: string) => void }) {
    const local = useRef<HTMLVideoElement>(null), remote = useRef<HTMLVideoElement>(null);
    const engine = useRef<JobBridgeMedia | null>(null);
    const latestSDP = useRef(call.remote_sdp);
    const [muted, setMuted] = useState(false), [state, setState] = useState("connecting");
    const [needsPlay, setNeedsPlay] = useState(false);
    const [mine, setMine] = useState<Visual>("off"), [theirs, setTheirs] = useState<Visual>(call.kind === "video" ? "camera" : "off");
    const [visualBusy, setVisualBusy] = useState(false), [visualError, setVisualError] = useState("");
    async function visual(next: Visual) {
        setVisualBusy(true); setVisualError("");
        try { await engine.current?.setVisual(next); }
        catch (error) {
            if ((error as Error).name !== "NotAllowedError") setVisualError("Die Freigabe konnte nicht gestartet werden.");
        } finally { setVisualBusy(false); }
    }
    const { id, kind, incoming, remote_sdp: remoteSDP } = call;
    useEffect(() => {
        let alive = true;
        const connection = new JobBridgeMedia({ local: local.current!, remote: remote.current!,
            onVisual: (side, mode) => { if (alive) (side === "local" ? setMine : setTheirs)(mode); },
            onSignal: async (type, sdp) => { if (alive) await update(id, device, type, sdp); },
            onState: value => {
                if (!alive) return;
                if (value === "failed") fail(id, "Die Medienverbindung wurde unterbrochen.");
                else if (value === "playback") setNeedsPlay(true);
                else setState(value);
            }
        });
        (async () => {
            const { data, error } = await db.rpc("chat_rtc_ice", { p_device: device, p_call: id });
            if (!alive) return;
            if (error || !Array.isArray(data)) throw Error("Die Verbindungsdaten fehlen.");
            await connection.start(!incoming, kind, data as unknown as RTCIceServer[]);
            if (!alive) return;
            engine.current = connection;
            await connection.receive(latestSDP.current);
        })().catch(error => {
            if (alive) fail(id, error?.name === "NotAllowedError" ? "Bitte erlaube den Zugriff auf Mikrofon und gegebenenfalls Kamera." : "Die Medienverbindung konnte nicht hergestellt werden.");
        });
        return () => { alive = false; engine.current = null; connection.stop(); };
    }, [device, fail, id, incoming, kind]);
    useEffect(() => {
        latestSDP.current = remoteSDP;
        void engine.current?.receive(remoteSDP).catch(() => fail(id, "Die Medienverbindung wurde unterbrochen."));
    }, [remoteSDP, fail, id]);
    return <>
        <p role="status">{state === "connected" ? (theirs === "screen" ? "Geteilter Bildschirm" : "Verbunden") : "Verbindung wird aufgebaut …"}</p>
        <div className={mine !== "off" || theirs !== "off" ? css.videos : css.audio}>
            <video ref={remote} autoPlay playsInline aria-label="Gesprächspartner" style={{visibility: theirs === "off" ? "hidden" : "visible"}} />
            <video ref={local} autoPlay playsInline muted aria-label="Deine Freigabe"
                style={{visibility: mine === "off" ? "hidden" : "visible", transform: mine === "camera" ? "scaleX(-1)" : "none"}} />
        </div>
        {needsPlay && <button className={css.choice} onClick={() => void remote.current?.play().then(() => setNeedsPlay(false)).catch(() => {})}>Ton aktivieren</button>}
        <div className={css.controls}>
          <button className={css.tool} aria-pressed={muted} disabled={state !== "connected"}
              onClick={() => { engine.current?.mute(!muted); setMuted(!muted); }}>{muted ? <MicOff /> : <Mic />}<span>{muted ? "Ton ein" : "Stumm"}</span></button>
          <button className={css.tool} aria-pressed={mine === "camera"} disabled={visualBusy || state !== "connected"}
              onClick={() => void visual(mine === "camera" ? "off" : "camera")}>{mine === "camera" ? <Video /> : <VideoOff />}<span>Kamera</span></button>
          {typeof navigator.mediaDevices?.getDisplayMedia === "function" && <button className={css.tool} disabled={visualBusy || state !== "connected"} aria-pressed={mine === "screen"}
              onClick={() => void visual(mine === "screen" ? "off" : "screen")}><MonitorUp /><span>Bildschirm</span></button>}
        </div>
        {visualError && <p role="alert">{visualError}</p>}
    </>;
}

export function ChatCallProvider({ userId, children }: { userId: string; children: ReactNode }) {
    // Distinct live tabs are separate receiver devices, including tabs opened by duplication.
    const [device] = useState(() => typeof window !== "undefined" && window.isSecureContext &&
        typeof navigator.mediaDevices?.getUserMedia === "function" && typeof RTCPeerConnection !== "undefined" ? crypto.randomUUID() : "");
    const [call, setCall] = useState<Call | null>(null);
    const [shared, setShared] = useState<Shared | null>(null);
    const [peerId, setPeerId] = useState("");
    const [notice, setNotice] = useState(""), [busy, setBusy] = useState(false);
    const latest = useRef<Call | null>(null), refresh = useRef<() => Promise<void>>(async () => {});
    const dialog = useRef<HTMLDialogElement>(null), lock = useRef(false), lastOK = useRef(0);
    useEffect(() => {
        if (!device || !userId) return;
        let alive = true, epoch = 0, lastPresence = 0, lastKeep = 0;
        const presence = async (ready: boolean) => {
            await db.rpc("chat_rtc_presence", { p_device: device, p_platform: "web", p_available: ready });
        };
        const poll = async () => {
            const generation = ++epoch;
            if (Date.now() - lastPresence > 18000) { lastPresence = Date.now(); await presence(true); }
            if (!alive) return;
            const active = latest.current;
            if (active?.status === "active" && Date.now() - lastKeep > 9000) {
                lastKeep = Date.now(); await update(active.id, device, "keep").catch(() => {});
            }
            if (!alive) return;
            const { data, error } = await db.rpc("chat_rtc_current", { p_device: device });
            if (!alive || generation !== epoch) return;
            if (error && (!latest.current || Date.now() - lastOK.current < 18000)) return;
            if (error) setNotice("Die Verbindung wurde unterbrochen."); else lastOK.current = Date.now();
            latest.current = data?.[0] ?? null; setCall(latest.current);
            if (latest.current && active?.id !== latest.current.id) setNotice("");
        };
        refresh.current = poll;
        void poll();
        const channel = db.channel("jobbridge-ring:" + userId, { config: { private: true } })
            .on("broadcast", { event: "call" }, () => { void poll(); }).subscribe();
        let timer: ReturnType<typeof setTimeout>;
        const tick = async () => { await poll(); if (alive) timer = setTimeout(tick, latest.current ? 1500 : 6500); };
        timer = setTimeout(tick, 2000);
        const wake = () => { if (document.visibilityState === "visible") { lastPresence = 0; void poll(); } };
        document.addEventListener("visibilitychange", wake);
        return () => {
            alive = false; clearTimeout(timer); document.removeEventListener("visibilitychange", wake);
            const current = latest.current; latest.current = null;
            if (current && (!current.incoming || current.status === "active")) void update(current.id, device, "end").catch(() => {});
            void presence(false); void db.removeChannel(channel); refresh.current = async () => {};
        };
    }, [device, userId]);
    const perform = async (action: () => Promise<void>) => {
        if (lock.current) return;
        lock.current = true; setBusy(true);
        try { await action(); await refresh.current(); }
        catch (error) { setNotice(error instanceof Error ? error.message : "Anruf nicht verfügbar."); }
        finally { lock.current = false; setBusy(false); }
    };
    const fail = useCallback((id: string, message: string) => {
        if (latest.current?.id !== id) return;
        // Hold the notice until this specific call has been closed on the server.
        void update(id, device, "end").catch(() => {}).finally(async () => { await refresh.current(); setNotice(message); });
    }, [device]);
    const ringing = call?.incoming && call.status === "ringing" ? call.id : null;
    useEffect(() => {
        if (!ringing) return;
        const ringtone = new Audio("/media/chat-ring.wav");
        ringtone.loop = true; ringtone.volume = 0.6;
        void ringtone.play().catch(() => {});
        return () => { ringtone.pause(); };
    }, [ringing]);
    const activeId = call?.status === "active" ? call.id : null;
    useEffect(() => {
        if (!activeId || !device) return;
        const controller = new AbortController();
        const signal = controller.signal;
        let timer: ReturnType<typeof setTimeout>;
        const startedAt = Date.now();
        const negotiate = async () => {
            try {
                const response = await fetch("/api/chat/meetings", { method: "POST", cache: "no-store", signal,
                    headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "transport", callId: activeId, deviceId: device }) });
                if (!response.ok) throw Error();
                const data = await response.json();
                const current = latest.current;
                if (signal.aborted || current?.id !== activeId) return;
                if (data.transport === "peer") setPeerId(activeId);
                else if (data.transport === "room" && typeof data.meetingId === "string")
                    setShared({ callId: activeId, kind: current.kind, partner: current.partner_name, meetingId: data.meetingId });
                else throw Error();
            } catch {
                if (signal.aborted) return;
                if (Date.now() - startedAt > 20000) fail(activeId, "Die Verbindung zum Anrufdienst konnte nicht hergestellt werden.");
                else timer = setTimeout(negotiate, 1600);
            }
        };
        void negotiate();
        return () => { controller.abort(); clearTimeout(timer); };
    }, [activeId, device, fail]);
    const modal = Boolean(!shared && (call || notice));
    useEffect(() => { if (modal && !dialog.current?.open) dialog.current?.showModal(); else if (!modal) dialog.current?.close(); }, [modal]);
    const leaveRoom = useCallback(async () => {
        const original = latest.current;
        if (original && original.id === shared?.callId) {
            try { await update(original.id, device, "end"); }
            catch { throw Error("Der Anruf konnte nicht beendet werden. Bitte versuche es erneut."); }
            await refresh.current();
        }
        setShared(null);
    }, [device, shared?.callId]);
    const dial: Dial = (id, kind) => {
        if (lock.current || latest.current || shared) return;
        if (!device) { setNotice("Dieser Browser unterstützt keine Anrufe."); return; }
        void perform(async () => {
            try {
                const permission = await navigator.mediaDevices.getUserMedia({ audio: true, video: kind === "video" });
                permission.getTracks().forEach(track => track.stop());
            } catch { throw Error(kind === "video" ? "Erlaube den Zugriff auf Mikrofon und Kamera." : "Erlaube den Mikrofonzugriff, um anzurufen."); }
            const { error: registration } = await db.rpc("chat_rtc_presence", { p_device: device, p_platform: "web", p_available: true });
            if (registration) throw Error("Anrufe sind gerade nicht verfügbar.");
            const { error } = await db.rpc("chat_rtc_start_shared", { p_application_id: id, p_device: device, p_call: crypto.randomUUID(), p_kind: kind });
            if (error) throw Error(["Kontakt gerade nicht erreichbar.", "Es läuft bereits ein Anruf."].includes(error.message) ? error.message : "Anruf nicht verfügbar.");
        });
    };
    return <Controls.Provider value={{ busy: Boolean(call || shared) || busy, open: dial }}>
        {shared && <SharedRoom key={shared.callId} id={shared.meetingId} deviceId={device}
            activeKind={shared.kind} partner={shared.partner} originalEnded={activeId !== shared.callId} onLeave={leaveRoom}/>}
        {children}
        <dialog className={css.dialog} ref={dialog} onCancel={event => { if (call || busy) event.preventDefault(); else setNotice(""); }} aria-label="JobBridge-Anruf">
            {call && <><div className={css.identity}>
                <span className={css.avatar} aria-hidden>{call.partner_name.trim().split(/\s+/).slice(0,2).map(part => part[0]).join("").toLocaleUpperCase()}</span>
                <h2>{call.partner_name}</h2>
            </div>
            {call.status === "active" && peerId === call.id ? <Media key={call.id} call={call} device={device} fail={fail} /> :
                <p role="status">{call.status === "active" ? "Verbindung wird aufgebaut …" : call.incoming ? "Eingehender " + (call.kind === "video" ? "Videoanruf" : "Sprachanruf") : "Es klingelt …"}</p>}
            {call.incoming && call.status === "ringing" && <button className={css.accept} disabled={busy} onClick={() => void perform(async () => {
                const { error } = await db.rpc("chat_rtc_accept_shared", { p_call: call.id, p_device: device });
                if (error) throw Error("Der Anruf ist nicht mehr verfügbar.");
            })}><Phone size={18}/> Annehmen</button>}
            <button className={css.end} disabled={busy} onClick={() => void perform(() => update(call.id,device,"end"))}><PhoneOff size={18}/>
                {call.incoming && call.status === "ringing" ? "Ablehnen" : "Auflegen"}</button></>}
            {notice && <><p role="alert">{notice}</p><button className={css.choice} onClick={() => setNotice("")}>Schließen</button></>}
        </dialog>
    </Controls.Provider>;
}
