"use client";

import { Dialog, DialogBackdrop, DialogPanel, DialogTitle } from "@headlessui/react";
import { X } from "lucide-react";
import type { ReactNode } from "react";
import styles from "./Guardian.module.css";

export function FamilyDialog({ open, onClose, title, children, closeLabel = "Schließen", busy = false }: {
    open: boolean; onClose: () => void; title: string; children: ReactNode; closeLabel?: string; busy?: boolean;
}) {
    return <Dialog open={open} onClose={() => { if (!busy) onClose(); }} className={`app-portal-surface ${styles.theme} ${styles.modalRoot}`}>
        <DialogBackdrop transition className={styles.backdrop} />
        <div className={styles.modalScroll}><div className={styles.modalAlign}>
            <DialogPanel transition className={`${styles.surface} ${styles.dialog} ${styles.familyDialog}`}>
                <button type="button" className={`${styles.iconButton} ${styles.close}`} onClick={onClose} disabled={busy} aria-label={closeLabel}>
                    <X size={20} aria-hidden="true" />
                </button>
                <DialogTitle as="h2">{title}</DialogTitle>
                {children}
            </DialogPanel>
        </div></div>
    </Dialog>;
}
