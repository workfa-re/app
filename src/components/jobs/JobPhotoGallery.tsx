"use client";

import { Dialog, DialogPanel, DialogTitle } from "@headlessui/react";
import { useState } from "react";
import styles from "./JobDetail.module.css";

export function JobPhotoGallery({ photoIds, title }: { photoIds: string[]; title: string }) {
    const [opened, setOpened] = useState<string | null>(null);
    const [unavailable, setUnavailable] = useState<string[]>([]);
    const shown = photoIds.filter(id => !unavailable.includes(id));
    if (!shown.length) return null;
    const url = (id: string) => "/api/jobs/photos/" + encodeURIComponent(id);
    return <section aria-label="Jobfotos">
        <div className={styles.photoGallery}>
            {shown.map((id, i) => <button key={id} type="button" onClick={() => setOpened(id)} aria-label={`Jobfoto ${i+1} von ${shown.length} vergrößern`}>
                <img src={url(id)} alt="" loading={i ? "lazy" : "eager"} decoding="async" onError={() => setUnavailable(list => [...new Set([...list, id])])}/>
            </button>)}
        </div>
        {opened && <Dialog open onClose={() => setOpened(null)} className={styles.photoViewer}>
            <div className={styles.photoBackdrop} aria-hidden />
            <DialogPanel className={styles.photoPanel}>
                <DialogTitle>{title}</DialogTitle>
                <img src={url(opened)} alt={`Jobfoto ${shown.indexOf(opened)+1} von ${shown.length}`}/>
                <div className={styles.photoActions}>
                    {shown.length > 1 && <><button type="button" disabled={shown[0] === opened} onClick={() => setOpened(shown[shown.indexOf(opened)-1])}>Zurück</button>
                        <button type="button" disabled={shown.at(-1) === opened} onClick={() => setOpened(shown[shown.indexOf(opened)+1])}>Weiter</button></>}
                    <button type="button" onClick={() => setOpened(null)}>Schließen</button>
                </div>
            </DialogPanel>
        </Dialog>}
    </section>;
}
