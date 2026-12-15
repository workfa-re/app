"use client";

import Link from "next/link";
import { useCallback, useEffect, useEffectEvent, useRef, useState, type FormEvent } from "react";
import { BookOpen, ChevronRight, RefreshCw } from "lucide-react";
import { levels, subjects, subjectIds, isSubject } from "@/lib/experts";
import {
    tutoringOfferHref, familyBudget, familyPrice, familySubject, familyTime, requestLabels,
    type FamilyItem, type FamilyOperation,
} from "@/lib/guardian/family-requests";
import { FamilyDialog } from "./FamilyDialog";
import { guardianAction } from "./guardian-client";
import styles from "./Guardian.module.css";

type Props = { owner: string; link: string; child: boolean; provider?: boolean; name: string };
const primary = `${styles.action} ${styles.glass} ${styles.primary}`;
const secondary = `${styles.action} ${styles.glass}`;

export function FamilyRequests({ owner, link, child, provider, name }: Props) {
    const [items, setItems] = useState<FamilyItem[] | null>(null);
    const [open, setOpen] = useState(false);
    const [archive, setArchive] = useState(false);
    const [busy, setBusy] = useState(false);
    const [message, setMessage] = useState("");
    const [error, setError] = useState("");
    const generation = useRef(0);
    const sending = useRef(false);
    const run = useCallback(async (operation: FamilyOperation) => {
        if (sending.current) return;
        const id = ++generation.current;
        const write = operation.action !== "list";
        sending.current = write;
        setBusy(true);
        setError("");
        if (write) setMessage("");
        try {
            const { familyRequests } = await import("@/app/guardian/access/requests");
            const result = await guardianAction(() => familyRequests(owner, link, operation));
            if (generation.current !== id) return;
            if ("error" in result) {
                if (!write || !["create", "resend"].includes(operation.action)) setItems(null);
                setError(result.error);
                return;
            }
            setItems(result.items);
            if (write) {
                setMessage(result.notice || "");
                setOpen(false);
            }
        } catch {
            if (generation.current === id) {
                setItems(null);
                setError("Bitte lade den aktuellen Stand, bevor du es erneut versuchst.");
            }
        } finally {
            if (generation.current === id) {
                sending.current = false;
                setBusy(false);
            }
        }
    }, [owner, link]);

    const refreshVisible = useEffectEvent(() => {
        if (!document.hidden && !open && !archive && !busy) void run({ action: "list" });
    });
    useEffect(() => {
        const version = generation;
        const refresh = () => refreshVisible();
        const timer = window.setTimeout(refresh, 0);
        const interval = window.setInterval(refresh, 60_000);
        document.addEventListener("visibilitychange", refresh);
        window.addEventListener("pageshow", refresh);
        return () => {
            ++version.current;
            window.clearTimeout(timer);
            window.clearInterval(interval);
            document.removeEventListener("visibilitychange", refresh);
            window.removeEventListener("pageshow", refresh);
        };
    }, [run]);
    useEffect(() => {
        if (open || archive) return;
        const expiry = Math.min(...(items ?? []).filter(i => ["pending", "approved"].includes(i.status)).map(i => Date.parse(i.expires)));
        if (!Number.isFinite(expiry)) return;
        const timer = window.setTimeout(() => void run({ action: "list" }), Math.max(10000, expiry - Date.now() + 1000));
        return () => window.clearTimeout(timer);
    }, [items, run, open, archive]);

    function submit(event: FormEvent<HTMLFormElement>) {
        event.preventDefault();
        const fields = new FormData(event.currentTarget);
        const subject = fields.get("subject");
        const year = Number(fields.get("year"));
        const cents = familyBudget(String(fields.get("budget")));
        if (!cents || !isSubject(subject) || !levels.includes(year)) {
            setError("Wähle Fach und Klasse und gib den Betrag zwischen 0,50 und 1.000 Euro ein.");
            return;
        }
        void run({ action: "create", subject, year, cents });
    }

    const active = items?.filter(i => i.status === "pending" || i.status === "approved") ?? [];
    const history = items?.filter(i => !active.includes(i)) ?? [];
    if (!child && !active.length && !history.length && !error && !message) return null;
    return <section className={styles.requests} aria-label="Familienanfragen" aria-busy={busy}>
        {child && <button type="button" aria-haspopup="dialog" className={styles.requestToggle}
            onClick={() => { setOpen(true); setMessage(""); setError(""); }}>
            <BookOpen size={19} aria-hidden="true" />Nachhilfe anfragen<ChevronRight size={16} aria-hidden="true" />
        </button>}
        <FamilyDialog open={child && open} busy={busy} onClose={() => { setOpen(false); setError(""); }} title="Nachhilfe anfragen">
            <form className={styles.requestForm} onSubmit={submit}>
                <label className={styles.field}>Fach
                    <select required name="subject" defaultValue="">
                        <option disabled value="">Fach wählen</option>
                        {subjectIds.map(value => <option key={value} value={value}>{subjects[value]}</option>)}
                    </select>
                </label>
                <div className={styles.pair}>
                    <label className={styles.field}>Klasse<select required name="year" defaultValue="">
                        <option value="" disabled>Wählen</option>{levels.map(value => <option key={value}>{value}</option>)}
                    </select></label>
                    <label className={styles.field}>Höchstbetrag (€)<input name="budget" required inputMode="decimal" maxLength={7} placeholder="z. B. 15,00" /></label>
                </div>
                <p className={styles.fieldHint}>{name} bekommt die Anfrage für 60 Minuten per E-Mail. Sie gilt sieben Tage und kostet nichts.</p>
                {error && <p role="alert" className={styles.error}>{error}</p>}
                <button className={styles.familyPrimary} disabled={busy} type="submit">{busy ? "Bitte warten …" : "Anfrage senden"}</button>
            </form>
        </FamilyDialog>
        {!open && error && <div role="alert" className={styles.error}><p>{error}</p>
            <button type="button" className={styles.quiet} disabled={busy} onClick={() => void run({ action: "list" })}>
                <RefreshCw size={15} aria-hidden="true" />Erneut laden
            </button>
        </div>}
        {message && <p role="status" className={styles.fieldHint}>{message}</p>}
        {active.map(item => <RequestRow key={item.id} item={item} child={child} provider={provider} busy={busy} run={run} />)}
        {!!history.length && <>
            <button type="button" className={styles.historyLink} onClick={() => setArchive(true)}>Frühere Anfragen ({history.length})<ChevronRight size={15} aria-hidden="true" /></button>
            <FamilyDialog open={archive} onClose={() => setArchive(false)} title="Frühere Anfragen" busy={busy}>
                <div className={styles.history}>
                    {history.map(item => <RequestRow key={item.id} item={item} child={child} provider={provider} busy={busy} run={run} />)}
                    {message && <p role="status">{message}</p>}
                    {error && <p role="alert">{error}</p>}
                </div>
            </FamilyDialog>
        </>}
    </section>;
}

function RequestRow({ item, child, provider, busy, run }: {
    item: FamilyItem; child: boolean; provider?: boolean; busy: boolean; run: (operation: FamilyOperation) => Promise<void>;
}) {
    const pending = item.status === "pending";
    const approved = item.status === "approved";
    const decide = (action: "cancel" | "approve" | "decline" | "revoke" | "resend") =>
        () => void run({ action, id: item.id });
    return <article className={styles.requestRow}>
        <div className={styles.requestMeta}>
            <span>Nachhilfe</span><strong>{requestLabels[item.status]}</strong>
        </div>
        <h4>{familySubject(item)}</h4>
        <p>60 Minuten · bis {familyPrice(item.cents)}</p>
        <p className={styles.fieldHint}>{pending ? "Antwort bis" : approved ? "Erlaubt bis" : requestLabels[item.status] + " am"}{" "}
            {familyTime(pending || approved || item.status === "expired" ? item.expires : item.decided ?? item.created)} Uhr</p>
        {pending && !child && <>
            <p className={styles.fieldHint}>Mit deiner Erlaubnis wird noch nichts gebucht oder bezahlt.</p>
            <div className={styles.actions}>
                <button className={primary} type="button" disabled={busy} onClick={decide("approve")}>Erlauben</button>
                <button className={secondary} type="button" disabled={busy} onClick={decide("decline")}>Ablehnen</button>
            </div>
        </>}
        {pending && child && <button className={styles.quiet} type="button" disabled={busy} onClick={decide("cancel")}>Anfrage zurückziehen</button>}
        {approved && <p className={styles.fieldHint}>{child
            ? "Dein Elternteil kann jetzt Nachhilfe für dich suchen."
            : "Noch nichts gebucht oder bezahlt."}</p>}
        {approved && !child && <Link className={secondary} prefetch={false} href={tutoringOfferHref(item.id, !!provider)}>
            {provider ? "Nachhilfe suchen" : "Anbieterprofil einrichten"}
        </Link>}
        {approved && !child && <button className={styles.quiet} type="button" disabled={busy} onClick={decide("revoke")}>Erlaubnis widerrufen</button>}
        {item.resend && <button className={styles.quiet} type="button" disabled={busy} onClick={decide("resend")}>E-Mail erneut senden</button>}
    </article>;
}
