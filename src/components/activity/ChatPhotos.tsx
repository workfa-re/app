"use client";

import { useEffect, useRef, useState } from "react";
import { ImagePlus, Plus, X } from "lucide-react";
import { supabaseBrowser } from "@/lib/supabaseClient";
import styles from "./ContactChat.module.css";

type Photo = { jpeg: string; url: string };
const limit = 393216;

async function preparePhoto(file: File): Promise<Photo> {
    if (!file.type.startsWith("image/") || file.size > 32 * 1024 * 1024) throw Error("Wähle ein Bild mit höchstens 32 MB.");
    const url = URL.createObjectURL(file);
    try {
        const image = new Image();
        image.src = url;
        await image.decode();
        const canvas = document.createElement("canvas");
        for (const longest of [1600, 1200, 900, 640]) {
            const scale = Math.min(1, longest / Math.max(image.naturalWidth, image.naturalHeight));
            canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
            canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
            const ctx = canvas.getContext("2d", { alpha: false });
            if (!ctx) break;
            ctx.fillStyle = "white";
            ctx.fillRect(0, 0, canvas.width, canvas.height);
            ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
            for (const quality of [0.84, 0.67]) {
                const blob = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, "image/jpeg", quality));
                if (!blob || blob.size > limit) continue;
                const data = await new Promise<string>((resolve, reject) => {
                    const reader = new FileReader();
                    reader.onload = () => resolve(String(reader.result));
                    reader.onerror = reject;
                    reader.readAsDataURL(blob);
                });
                return { url: data, jpeg: data.slice(data.indexOf(",") + 1) };
            }
        }
        throw Error("Dieses Bild ist zu groß.");
    } finally { URL.revokeObjectURL(url); }
}

export function useChatPhoto(threadId: string) {
    const [photo, setPhoto] = useState<Photo | null>(null);
    const [preparing, setPreparing] = useState(false);
    const [error, setError] = useState("");
    const revision = useRef(0);
    useEffect(() => {
        setPhoto(null); setPreparing(false); setError("");
        return () => { revision.current++; };
    }, [threadId]);
    async function select(file?: File) {
        const ticket = ++revision.current;
        setError(""); setPhoto(null); setPreparing(Boolean(file));
        if (!file) return;
        try {
            const result = await preparePhoto(file);
            if (ticket === revision.current) setPhoto(result);
        } catch {
            if (ticket === revision.current) setError("Dieses Foto konnte nicht vorbereitet werden. Wähle ein anderes Bild.");
        } finally { if (ticket === revision.current) setPreparing(false); }
    }
    return { photo, select, preparing, error };
}

export function PhotoPicker({ onSelect, disabled }: { onSelect: (file?: File) => void; disabled: boolean }) {
    const input = useRef<HTMLInputElement>(null);
    return <>
        <button type="button" className={styles.icon} disabled={disabled} aria-label="Foto hinzufügen" onClick={() => input.current?.click()}><Plus size={21}/></button>
        <input ref={input} hidden type="file" accept="image/*" onChange={event => {
            const file = event.target.files?.[0];
            event.target.value = "";
            if (file) onSelect(file);
        }}/>
    </>;
}

export function PhotoPreview({ value, disabled }: { value: ReturnType<typeof useChatPhoto>; disabled: boolean }) {
    if (value.error) return <p role="alert" className={styles.error}>{value.error}</p>;
    if (value.preparing) return <p role="status">Foto wird vorbereitet …</p>;
    if (!value.photo) return null;
    return <div className={styles.preview}><img src={value.photo.url} alt="Ausgewähltes Foto" /><span>Foto zum Senden</span>
        <button type="button" className={styles.icon} aria-label="Foto entfernen" disabled={disabled} onClick={() => void value.select()}><X size={17}/></button></div>;
}

export function ChatPhoto({ id, direct = false }: { id: string; direct?: boolean }) {
    const node = useRef<HTMLButtonElement>(null);
    const viewer = useRef<HTMLDialogElement>(null);
    const [visible, setVisible] = useState(false);
    const [jpeg, setJpeg] = useState("");
    const [failed, setFailed] = useState(false);
    const [attempt, setAttempt] = useState(0);
    useEffect(() => {
        if (!node.current || !("IntersectionObserver" in window)) { setVisible(true); return; }
        const observer = new IntersectionObserver(entries => {
            if (entries.some(item => item.isIntersecting)) { setVisible(true); observer.disconnect(); }
        }, { rootMargin: "250px" });
        observer.observe(node.current);
        return () => observer.disconnect();
    }, []);
    useEffect(() => {
        if (!visible) return;
        let active = true;
        setFailed(false);
        void supabaseBrowser.rpc(direct ? "chat_direct_read_photo" : "chat_read_photo", { p_message_id: id }).then(({ data, error }) => {
            if (!active) return;
            if (error || typeof data !== "string" || !data) setFailed(true);
            else setJpeg("data:image/jpeg;base64," + data);
        });
        return () => { active = false; };
    }, [id, direct, visible, attempt]);
    return <>
        <button type="button" ref={node} className={styles.photo} disabled={!jpeg && !failed} aria-label={failed ? "Foto erneut laden" : "Foto vergrößern"}
            onClick={() => { if (jpeg) viewer.current?.showModal(); else if (failed) setAttempt(i => i + 1); }}>
            {jpeg ? <img src={jpeg} alt="Geteiltes Foto" /> : <><ImagePlus size={20}/>{failed ? "Erneut laden" : "Foto wird geladen …"}</>}
        </button>
        {jpeg && <dialog ref={viewer} aria-label="Geteiltes Foto" className={styles.viewer} onClick={e => { if (e.target === e.currentTarget) viewer.current?.close(); }}>
            <button type="button" autoFocus aria-label="Foto schließen" onClick={() => viewer.current?.close()}><X/></button><img src={jpeg} alt="Geteiltes Foto"/>
        </dialog>}
    </>;
}

export function photoCaption(content: string): string {
    if (content === "Foto") return "";
    const marker = "📷 ";
    return content.startsWith(marker) ? content.slice(marker.length) : content;
}
