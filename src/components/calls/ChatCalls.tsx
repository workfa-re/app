"use client";

import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { Mic, MicOff, Phone, PhoneOff, Video, VideoOff, MonitorUp, Users } from "lucide-react";
import { supabaseBrowser as db } from "@/lib/supabaseClient";
import type { Database } from "@/lib/types/supabase";
import { JobBridgeMedia } from "@/lib/calls/media.mjs";
import css from "./ChatCalls.module.css";

type Call = Database["public"]["Functions"]["chat_rtc_current"]["Returns"][number];
type CallControls = { open: (id: string) => void; busy: boolean };
const Controls = createContext<CallControls | null>(null);

export function ChatCallButton({ conversationId }: { conversationId: string }) {
    const controls = useContext(Controls);
    if (!controls) return null;
    return <button type="button" className={css.dial} aria-label="Audioanruf starten" title="Audioanruf starten" disabled={controls.busy}
        onClick={() => controls.open(conversationId)}><Phone size={18} aria-hidden /></button>;
}

async function update(call: string, device: string, action: string, sdp?: string) {
    const { error } = await db.rpc("chat_rtc_update", { p_call: call, p_device: device, p_action: action, ...(sdp && { p_sdp: sdp }) });
    if (error) throw Error(error.message);
}

type Visual = "off" | "camera" | "screen";

async function meeting(action: "create" | "find", callId: string): Promise<string | null> {
    const response = await fetch("/api/chat/meetings", { method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action, callId }), cache: "no-store" });
    if (!response.ok) return null;
    const { meetingId } = await response.json();
    return typeof meetingId === "string" && /^[a-f0-9-]{36}$/i.test(meetingId) ? "/app-home/meeting/" + meetingId : null;
}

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
    const [handoff, setHandoff] = useState(""), [notice, setNotice] = useState(""), [busy, setBusy] = useState(false);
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
            if (!error && active?.status === "active" && !latest.current) {
                void meeting("find", active.id).then(path => { if (alive && path && !latest.current) setHandoff(path); }).catch(() => {});
            }
            if (latest.current) { setHandoff(""); setNotice(""); }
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
    const modal = Boolean(handoff || call || notice);
    useEffect(() => { if (modal && !dialog.current?.open) dialog.current?.showModal(); else if (!modal) dialog.current?.close(); }, [modal]);
    const close = () => { setHandoff(""); setNotice(""); };
    return <Controls.Provider value={{ busy: Boolean(call) || busy, open: id => {
        if (!device) { setNotice("Dieser Browser unterstützt keine Anrufe."); return; }
        void perform(async () => {
            try {
                const permission = await navigator.mediaDevices.getUserMedia({audio: true, video: false});
                permission.getTracks().forEach(track => track.stop());
            } catch { throw Error("Erlaube den Mikrofonzugriff, um anzurufen."); }
            const { error: registration } = await db.rpc("chat_rtc_presence", { p_device: device, p_platform: "web", p_available: true });
            if (registration) throw Error("Anrufe sind gerade nicht verfügbar.");
            const { error } = await db.rpc("chat_rtc_start", { p_application_id: id, p_device: device, p_call: crypto.randomUUID(), p_kind: "audio" });
            if (error) throw Error(["Kontakt gerade nicht erreichbar.", "Es läuft bereits ein Anruf."].includes(error.message) ? error.message : "Anruf nicht verfügbar.");
        });
    } }}>
      {children}
      <dialog className={css.dialog} ref={dialog} onCancel={e => { if (call || busy) e.preventDefault(); else close(); }} aria-label="JobBridge-Anruf">
        {handoff && !call && <><h2>Im Meeting fortfahren</h2><p>Dein Gespräch hat einen gemeinsamen Meetingraum.</p>
            <a className={css.choice} href={handoff}>Meeting öffnen</a><button className={css.choice} onClick={close}>Schließen</button></>}
        {call && <><div className={css.identity}>
              {(call.kind === "audio" || call.status !== "active") && <span className={css.avatar} aria-hidden>{call.partner_name.trim().split(/\s+/).slice(0,2).map(part => part[0]).join("").toLocaleUpperCase()}</span>}
              <h2>{call.partner_name}</h2>
            </div>
            {call.status === "active" ? <Media key={call.id} call={call} device={device} fail={fail} /> :
                <p role="status">{call.incoming ? "Eingehender " + (call.kind === "video" ? "Videoanruf" : "Audioanruf") : "Es klingelt …"}</p>}
            {call.status === "active" && <button className={css.room} disabled={busy} onClick={() => void perform(async () => {
                const path = await meeting("create", call.id);
                if (!path) throw Error("Das Meeting ist gerade nicht verfügbar.");
                await update(call.id, device, "end");
                window.location.assign(path);
            })}><Users size={18} /> Ins Meeting wechseln</button>}
            {call.incoming && call.status === "ringing" && <button className={css.accept} disabled={busy} onClick={() => void perform(() => update(call.id,device,"accept"))}><Phone size={18} /> Annehmen</button>}
            <button className={css.end} disabled={busy} onClick={() => void perform(() => update(call.id,device,"end"))}><PhoneOff size={18} />
                {call.incoming && call.status === "ringing" ? "Ablehnen" : "Auflegen"}</button></>}
        {notice && <><p role="alert">{notice}</p><button className={css.choice} onClick={close}>Schließen</button></>}
      </dialog>
    </Controls.Provider>;
}
