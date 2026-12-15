"use client";

import Image from "next/image";
import Link from "next/link";
import { ArrowUpRight, CircleHelp, Moon, Sun, X } from "lucide-react";
import { useId, useRef, type ReactNode } from "react";
import { useTheme } from "@/components/providers/ThemeProvider";
import styles from "./Guardian.module.css";

export function GuardianShell({ children, title, description, eyebrow, action, wide = false, illustrate = false }: {
    children: ReactNode;
    title: string;
    description?: string;
    eyebrow?: string;
    wide?: boolean;
    action?: ReactNode;
    illustrate?: boolean;
}) {
    const { resolvedTheme, setTheme } = useTheme();
    const dark = resolvedTheme === "dark";
    const help = useRef<HTMLDialogElement>(null);
    const heading = useId();
    return <div className={`app-portal-surface ${styles.theme} ${styles.page}`}>
        <header className={styles.siteHeader}>
            <Link href="/guardian/access" prefetch={false} className={styles.brand} aria-label="JobBridge Familienbereich">
                <Image src={`/brand/email/v1/glass${dark ? "-dark" : ""}.png`} width={48} height={57} alt="" unoptimized priority />
                <span>JobBridge</span>
            </Link>
            <div className={styles.tools}>
                <button type="button" className={styles.help} onClick={() => help.current?.showModal()} aria-haspopup="dialog">
                    <CircleHelp size={17} aria-hidden="true" /> Was ist JobBridge?
                </button>
                <button type="button" className={`${styles.iconButton} ${styles.glass}`}
                    aria-label={dark ? "Helles Farbschema aktivieren" : "Dunkles Farbschema aktivieren"}
                    onClick={() => setTheme(dark ? "light" : "dark")}>
                    {dark ? <Sun size={19} strokeWidth={1.6} aria-hidden="true" /> : <Moon size={19} strokeWidth={1.6} aria-hidden="true" />}
                </button>
            </div>
        </header>
        <dialog ref={help} className={styles.about} aria-labelledby={heading}>
            <button type="button" className={`${styles.iconButton} ${styles.glass}`} aria-label="Schließen" onClick={() => help.current?.close()}>
                <X size={18} aria-hidden="true" />
            </button>
            <Image src="/media/onboarding/illustrations/nachbarschaft.svg" width={126} height={84} alt="" unoptimized />
            <h2 id={heading}>Was ist JobBridge?</h2>
            <p>Bei JobBridge finden Jugendliche und junge Erwachsene von 14 bis 20 Jahren passende Jobs, etwa Gartenhilfe oder Nachhilfe.</p>
            <h3>Wofür ist die Elternfreigabe?</h3>
            <p>Unter 18 braucht dein Kind deine Zustimmung, um sich zu bewerben und mit Anbietern zu schreiben. Prüft vor jeder Zusage gemeinsam die Aufgabe, die Arbeitszeiten und den Treffpunkt.</p>
            <h3>Was siehst du als Elternteil?</h3>
            <p>Mit einer aktiven Freigabe im Familienkonto siehst du Aufträge, Kontakte und die Zahlungsübersicht. Private Chatverläufe bleiben privat. Über Nachhilfe für dein Kind entscheidest du einzeln.</p>
            <a href="https://jobbridge.app" rel="noreferrer" target="_blank" className={styles.quiet}>
                JobBridge kennenlernen <ArrowUpRight size={16} aria-hidden="true" />
            </a>
        </dialog>
        <main className={`${styles.main}${wide ? ` ${styles.familyMain}` : ""}`}>
            <div className={styles.heading}>
                {illustrate && <Image src="/media/onboarding/illustrations/zusammen.svg" width={126} height={84} alt="" priority unoptimized />}
                {eyebrow ? <span className={styles.eyebrow}>{eyebrow}</span> : null}
                {action ? <div className={styles.familyTitle}><h1>{title}</h1>{action}</div> : <h1>{title}</h1>}
                {description ? <p>{description}</p> : null}
            </div>
            {children}
        </main>
    </div>;
}
