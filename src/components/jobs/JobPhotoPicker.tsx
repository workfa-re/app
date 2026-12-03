"use client";
import { useState } from "react";
import { Camera, X } from "lucide-react";
import styles from "./JobForm.module.css";

async function prepare(file: File) {
    if (file.size > 18_000_000) throw Error("Bitte wähle ein Foto unter 18 MB.");
    const url = URL.createObjectURL(file);
    try {
        const image = new Image();
        image.src = url;
        await image.decode();
        const canvas = document.createElement("canvas");
        for (const edge of [1400, 1000, 720]) {
            const ratio = Math.min(1, edge / Math.max(image.naturalWidth, image.naturalHeight));
            canvas.width = Math.max(1, Math.round(image.naturalWidth * ratio));
            canvas.height = Math.max(1, Math.round(image.naturalHeight * ratio));
            const ctx = canvas.getContext("2d", { alpha: false });
            if (!ctx) break;
            ctx.fillStyle = "#fff";
            ctx.fillRect(0, 0, canvas.width, canvas.height);
            ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
            const jpeg = canvas.toDataURL("image/jpeg", 0.79);
            if (jpeg.length <= 244_000) return jpeg;
        }
        throw Error("Das Foto konnte nicht verkleinert werden.");
    } finally { URL.revokeObjectURL(url); }
}

export function JobPhotoPicker({ photos, onChange, pending, setPending }: {
    photos: string[]; onChange: (photos: string[]) => void; pending: boolean; setPending: (busy: boolean) => void;
}) {
    const [error,setError] = useState("");
    async function add(files: File[]) {
        if (!files.length) return;
        setError("");
        if (files.length + photos.length > 3) { setError("Du kannst bis zu drei Fotos hinzufügen."); return; }
        setPending(true);
        try {
            const next = [...photos];
            for (const file of files) next.push(await prepare(file));
            onChange(next);
        } catch { setError("Dieses Foto konnte nicht übernommen werden. Wähle ein JPG, PNG oder WebP mit höchstens 18 MB."); }
        finally { setPending(false); }
    }
    return <fieldset disabled={pending} className={styles.photos}>
        <legend className={styles.label}>Jobfotos <span>Optional</span></legend>
        <div className={styles.photoStrip}>
            {photos.map((src,i) => <div key={i} className={styles.photoPreview}>
                {/* The preview is generated on this device after decoding and resizing the source. */}
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={src} alt={i === 0 ? "Titelbild" : "Jobfoto " + (i+1)}/>
                <button type="button" aria-label={"Foto " + (i+1) + " entfernen"} onClick={() => onChange(photos.filter((_,index)=>index!==i))}><X size={16}/></button>
                <input type="hidden" name="job_photo" value={src.slice("data:image/jpeg;base64,".length)}/>
            </div>)}
            {photos.length < 3 && <label className={styles.addPhoto}><Camera size={20} aria-hidden="true"/>
                <span>{pending ? "Wird geladen …" : "Fotos wählen"}</span>
                <input type="file" accept="image/jpeg,image/png,image/webp" multiple onChange={event => {
                    const files = Array.from(event.target.files ?? []);
                    event.target.value = "";
                    void add(files);
                }}/>
            </label>}
        </div>
        {error && <p role="alert" className={styles.saveError}>{error}</p>}
    </fieldset>;
}
