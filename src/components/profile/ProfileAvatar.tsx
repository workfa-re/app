"use client";

import { Dialog, DialogPanel, DialogTitle } from "@headlessui/react";
import styles from "./ProfileAvatar.module.css";
import { useState } from "react";
import { profileInitials } from "./public-profile";

export function ProfileAvatar({ url, name, className, expandable = false }: { url: string | null; name: string; className: string; expandable?: boolean }) {
    const [failedUrl, setFailedUrl] = useState<string | null>(null);
    const [expanded, setExpanded] = useState(false);
    const avatar = <span className={className} aria-hidden="true">
        {url && failedUrl !== url
            ? <img src={url} alt="" decoding="async" onError={() => setFailedUrl(url)} />
            : <span>{profileInitials(name)}</span>}
    </span>;
    if (!expandable || !url || failedUrl === url) return avatar;
    return <>
        <button type="button" className={styles.trigger} aria-label={`Profilbild von ${name} vergrößern`} onClick={() => setExpanded(true)}>{avatar}</button>
        <Dialog open={expanded} onClose={() => setExpanded(false)} className={styles.viewer}>
            <div className={styles.backdrop} aria-hidden="true" />
            <DialogPanel className={styles.panel}>
                <img src={url} alt={`Profilbild von ${name}`} className={styles.photo} />
                <div className={styles.caption}>
                    <DialogTitle>{name}</DialogTitle>
                    <button type="button" onClick={() => setExpanded(false)}>Schließen</button>
                </div>
            </DialogPanel>
        </Dialog>
    </>;
}
