"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import Image from "next/image";
import { useRouter } from "next/navigation";
import { ArrowLeft, ArrowRight, Check, ChevronRight, FileUp } from "lucide-react";
import {
    levels,
    subjectIds,
    subjects,
    type Subject,
    type Expertise,
    type ExpertRequest,
} from "@/lib/experts";
import { saveExpertise, withdrawExpertise, replyToReview } from "@/app/app-home/profile/experts/actions";
import { Interview, PreferredTime } from "./Interview";
import { ExpertIcon } from "./ExpertIcon";
import styles from "./Experts.module.css";

const errors: Record<string, string> = {
    date: "Wähle einen neuen Termin ab 15 Uhr innerhalb der nächsten 90 Tage.",
    guardian: "Für deinen Antrag fehlt noch die Elternfreigabe.",
    ineligible: "Das Programm ist für bestätigte Konten zur Jobsuche von 14 bis 20 Jahren verfügbar.",
    limit: "Heute hast du schon viele Anträge eingereicht. Versuche es morgen noch einmal.",
    duplicate: "Ein Fach ist bereits in Prüfung. Aktualisiere die Übersicht.",
    image: "Das Bild lässt sich nicht lesen. Wähle einen kleineren Ausschnitt als JPG oder PNG.",
    invalid: "Prüfe deine Auswahl und versuche es noch einmal.",
    changed: "Der Status hat sich geändert. Aktualisiere die Übersicht.",
};
const pending = (r: ExpertRequest) => r.status === "reviewing" || r.status === "open";
const validThrough = new Intl.DateTimeFormat("de-DE", {
    month: "long",
    year: "numeric",
    timeZone: "UTC",
});
const until = (day: string) =>
    new Intl.DateTimeFormat("de-DE", { dateStyle: "medium", timeZone: "UTC" }).format(new Date(day));
async function prepare(file: File) {
    if (file.size > 15_000_000 || !["image/jpeg", "image/png", "image/webp"].includes(file.type))
        throw Error();
    const src = await createImageBitmap(file);
    try {
        const canvas = document.createElement("canvas");
        const scale = Math.min(1, 1950 / Math.max(src.width, src.height));
        canvas.width = Math.round(src.width * scale);
        canvas.height = Math.round(src.height * scale);
        const ctx = canvas.getContext("2d");
        if (!ctx) throw Error();
        ctx.fillStyle = "#fff";
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        ctx.drawImage(src, 0, 0, canvas.width, canvas.height);
        for (const quality of [0.86, 0.73, 0.6]) {
            const data = canvas.toDataURL("image/jpeg", quality).split(",")[1];
            if (data?.length <= 780000) return data;
        }
        throw Error();
    } finally {
        src.close();
    }
}

type Step = "home" | "archive" | "subjects" | "proof";
export function ExpertHub({
    initial,
    subject,
    level,
}: {
    initial: Expertise;
    subject?: Subject;
    level?: number;
}) {
    const router = useRouter();
    const activeStep = useRef<HTMLHeadingElement>(null);
    const [latest, setLatest] = useState<{ base: Expertise; value: Expertise }>();
    const data = latest?.base === initial ? latest.value : initial;
    const rows = data.requests ?? [];
    const busy = (s: Subject) => rows.some((r) => r.subject === s && pending(r));
    const [step, setStep] = useState<Step>(subject && !busy(subject) && data.canSubmit ? "proof" : "home");
    const [selected, setSelected] = useState<Subject[]>(subject ? [subject] : []);
    const [method, setMethod] = useState<"call" | "certificate">("certificate");
    const [goal, setGoal] = useState(level ?? 0);
    const [preferred, choose] = useState("");
    const [image, setImage] = useState<string>();
    const [loading, setLoading] = useState(false);
    const [error, setError] = useState("");
    const [notice, setNotice] = useState("");
    const [answerId, setAnswerId] = useState<string>();
    const [confirmId, setConfirmId] = useState<string>();
    const earned = rows
        .filter((r) => r.active)
        .sort((a, b) => (b.level ?? 0) - (a.level ?? 0))
        .filter((r, i, all) => all.findIndex((item) => item.subject === r.subject) === i);
    const waiting = rows.filter((r) => pending(r) || r.status === "needs_info");
    const past = rows.filter((r) => r.status === "rejected" || (r.status === "approved" && !r.active));
    const priority = (r: ExpertRequest) => (r.status === "needs_info" ? 0 : r.callAt && !r.attended ? 1 : 2);
    waiting.sort((a, b) => priority(a) - priority(b) || (a.callAt || "").localeCompare(b.callAt || ""));
    const go = (next: Step) => {
        setStep(next);
        setImage(undefined);
        setError("");
        setNotice("");
        setConfirmId(undefined);
        setAnswerId(undefined);
        requestAnimationFrame(() => {
            window.scrollTo(0, 0);
            activeStep.current?.focus({ preventScroll: true });
        });
    };
    useEffect(() => {
        if (step !== "home" || !data.requests?.some(pending)) return;
        const refresh = () => {
            if (document.visibilityState === "visible") router.refresh();
        };
        const timer = setInterval(
            refresh,
            data.requests?.some((r) => pending(r) && r.method === "call") ? 15000 : 60000,
        );
        window.addEventListener("focus", refresh);
        return () => {
            clearInterval(timer);
            window.removeEventListener("focus", refresh);
        };
    }, [step, router, data.requests]);
    const start = (r?: ExpertRequest, call = false) => {
        setSelected(r ? [r.subject] : []);
        choose("");
        setGoal(r?.requested ?? level ?? 0);
        setMethod(call ? "call" : "certificate");
        go(r ? "proof" : "subjects");
    };
    const submit = async (id?: string) => {
        if (loading || (!id && method === "call" && (!preferred || !goal))) return;
        setLoading(true);
        setError("");
        try {
            const next = id
                ? await withdrawExpertise(id)
                : await saveExpertise({
                      subjects: selected,
                      method,
                      level: goal,
                      proposalAt: method === "call" ? preferred : undefined,
                      image: method === "certificate" ? image : undefined,
                  });
            if (next.error) {
                if (next.error === "date") choose("");
                setError(next.error);
                return;
            }
            setLatest({ base: initial, value: next });
            go("home");
            if (id) setNotice("Antrag zurückgezogen.");
            if (subject) router.replace("/app-home/profile/experts");
            router.refresh();
        } catch {
            setError("unavailable");
        } finally {
            setLoading(false);
        }
    };
    const update = (next: Expertise, message: string) => {
        setNotice("");
        setError(next.error ?? "");
        if (!next.error) {
            setLatest({ base: initial, value: next });
            setNotice(message);
            setConfirmId(undefined);
            setAnswerId(undefined);
            router.refresh();
        }
        if (next.error) activeStep.current?.focus();
    };
    const requestRow = (r: ExpertRequest) => {
        const active = pending(r) || r.status === "needs_info";
        const interview = pending(r) && r.method === "call";
        const proof = r.method === "certificate" ? "Zeugnis" : "Nachweis";
        const withdraw = active && (
            <button
                className={styles.withdraw}
                aria-label="Antrag zurückziehen"
                disabled={loading}
                onClick={() => setConfirmId(r.id)}
            >
                Zurückziehen
            </button>
        );
        const canResubmit =
            data.canSubmit &&
            !busy(r.subject) &&
            !rows.some(
                (entry) => entry.subject === r.subject && entry.status === "needs_info" && entry.id !== r.id,
            );
        const answering = answerId === r.id && r.status === "needs_info" && data.canSubmit;
        const confirming = confirmId === r.id;
        return (
            <article key={r.id} className={styles.request} aria-labelledby={`subject-${r.id}`}>
                <h3 id={`subject-${r.id}`}>
                    {subjects[r.subject]}
                    {r.requested && <span> bis Klasse {r.requested}</span>}
                </h3>
                {!interview && !answering && !confirming && withdraw}
                {!active ? (
                    <small>
                        {r.withdrawn
                            ? "Zurückgezogen"
                            : r.status === "approved"
                              ? "Abgelaufen"
                              : "Nicht freigegeben"}
                        {r.createdAt && ` · Antrag vom ${until(r.createdAt)}`}
                    </small>
                ) : (
                    !interview &&
                    !r.feedback && (
                        <p>
                            {r.status === "needs_info"
                                ? "Rückfrage vom Team"
                                : r.status === "reviewing"
                                  ? "In Prüfung"
                                  : `${proof} eingereicht`}
                        </p>
                    )
                )}
                {r.feedback && r.status !== "approved" && !r.withdrawn && (
                    <p className={styles.reply}>{r.feedback}</p>
                )}
                {confirming && active ? (
                    <div className={styles.options}>
                        <span>{r.callAt ? "Antrag und Termin zurückziehen?" : "Antrag zurückziehen?"}</span>
                        <button disabled={loading} onClick={() => submit(r.id)}>
                            Ja, zurückziehen
                        </button>
                        <button onClick={() => setConfirmId(undefined)}>Abbrechen</button>
                    </div>
                ) : interview ? (
                    <Interview
                        key={r.meetingId ?? r.proposalAt ?? "pending"}
                        request={r}
                        allowed={!!data.canSubmit}
                        updated={update}
                        withdraw={withdraw}
                    />
                ) : answering ? (
                    <form
                        className={styles.answer}
                        onSubmit={async (event) => {
                            event.preventDefault();
                            const message = String(new FormData(event.currentTarget).get("message") ?? "");
                            if (!message.trim() || loading) return;
                            setLoading(true);
                            try {
                                update(
                                    await replyToReview(r.id, r.feedback, message),
                                    "Deine Antwort ist beim Team eingegangen.",
                                );
                            } catch {
                                setError("unavailable");
                            } finally {
                                setLoading(false);
                            }
                        }}
                    >
                        <label>
                            Deine Antwort
                            <textarea
                                name="message"
                                rows={3}
                                maxLength={400}
                                required
                                placeholder="Schreib dem JobBridge-Team …"
                            />
                        </label>
                        <div>
                            <button className={styles.text} disabled={loading}>
                                Antwort senden
                            </button>
                            <button type="button" onClick={() => setAnswerId(undefined)}>
                                Abbrechen
                            </button>
                        </div>
                    </form>
                ) : (
                    <div className={styles.options}>
                        {r.status === "needs_info" && data.canSubmit && (
                            <button className={styles.text} onClick={() => setAnswerId(r.id)}>
                                Antworten
                            </button>
                        )}
                        {canResubmit &&
                            (active ? (
                                <button onClick={() => start(r, r.method === "call")}>Nachweis ändern</button>
                            ) : (
                                <>
                                    <button onClick={() => start(r)}>Nachweis einreichen</button>
                                    <button onClick={() => start(r, true)}>Gespräch anfragen</button>
                                </>
                            ))}
                    </div>
                )}
            </article>
        );
    };
    const problem = error || data.error;
    return (
        <section className={styles.page}>
            <header className={styles.pageTitle}>
                {step === "home" ? (
                    <Link className={styles.back} href="/app-home/profile" aria-label="Zurück zum Profil">
                        <ArrowLeft size={20} aria-hidden />
                    </Link>
                ) : (
                    <button
                        className={styles.back}
                        disabled={loading}
                        aria-label={step === "proof" ? "Fächer ändern" : "Zurück zum Expertenbereich"}
                        onClick={() => go(step === "proof" ? "subjects" : "home")}
                    >
                        <ArrowLeft size={20} aria-hidden />
                    </button>
                )}
                <h1 ref={activeStep} tabIndex={-1}>
                    {
                        {
                            home: "Expertenbereich",
                            archive: "Abgeschlossene Anträge",
                            subjects: "Welche Fächer liegen dir?",
                            proof: selected.length === 1 ? subjects[selected[0]] : "Dein Nachweis",
                        }[step]
                    }
                </h1>
            </header>
            {notice && (
                <p className={styles.notice} role="status">
                    {notice}
                </p>
            )}
            {problem && (
                <div className={styles.error} role="alert">
                    {errors[problem] ??
                        "Der Expertenbereich ist gerade nicht erreichbar. Bitte versuche es erneut."}{" "}
                    {data.error !== "ineligible" && (
                        <button
                            onClick={() => {
                                setError("");
                                router.refresh();
                            }}
                        >
                            Aktualisieren
                        </button>
                    )}
                </div>
            )}
            {step === "home" && !data.error && (
                <>
                    <section className={styles.award}>
                        <div>
                            <h2>{earned.length ? "Auszeichnung für Nachhilfe" : "Nachhilfe"}</h2>
                            {earned.length ? (
                                <ul className={styles.credentials}>
                                    {earned.map((r) => (
                                        <li key={r.id}>
                                            <strong>
                                                {subjects[r.subject]} <span>bis Klasse {r.level}</span>
                                            </strong>
                                            {r.until && (
                                                <time
                                                    dateTime={r.until}
                                                    title={`Gültig bis ${until(r.until)}`}
                                                >
                                                    <ExpertIcon size={18} />
                                                    <span>
                                                        Gültig bis {validThrough.format(new Date(r.until))}
                                                    </span>
                                                </time>
                                            )}
                                        </li>
                                    ))}
                                </ul>
                            ) : (
                                <p>
                                    Wähle deine Fächer und belege sie mit einem Zeugnis oder im Fachgespräch.
                                </p>
                            )}
                            {data.canSubmit ? (
                                <button
                                    className={earned.length ? styles.addSubject : styles.primary}
                                    onClick={() => start()}
                                >
                                    {earned.length ? "Fach oder Klasse ergänzen" : "Fächer auswählen"}
                                    <ArrowRight size={17} />
                                </button>
                            ) : (
                                <Link className={styles.primary} href="/guardian/access">
                                    Elternfreigabe prüfen
                                    <ArrowRight size={17} />
                                </Link>
                            )}
                        </div>
                        {!earned.length && (
                            <Image
                                src="/illustrations/auszeichnung.svg"
                                unoptimized
                                alt=""
                                width="162"
                                height="170"
                            />
                        )}
                    </section>
                    {waiting.length > 0 && (
                        <section>
                            <h2>Offene Anträge</h2>
                            {waiting.map(requestRow)}
                        </section>
                    )}
                    {past.length > 0 && (
                        <button className={styles.archive} onClick={() => go("archive")}>
                            Abgeschlossene Anträge ({past.length}) <ChevronRight size={17} aria-hidden />
                        </button>
                    )}
                </>
            )}
            {step === "archive" && !data.error && (
                <section>
                    {past.length ? past.map(requestRow) : <p>Keine abgeschlossenen Anträge.</p>}
                </section>
            )}
            {step === "subjects" && (
                <>
                    <div className={styles.list}>
                        {subjectIds.map((s) => {
                            const checked = selected.includes(s);
                            const active = earned.find((r) => r.subject === s);
                            return (
                                <button
                                    key={s}
                                    type="button"
                                    disabled={busy(s)}
                                    aria-pressed={checked && !busy(s)}
                                    onClick={() =>
                                        setSelected(
                                            checked ? selected.filter((a) => a !== s) : [...selected, s],
                                        )
                                    }
                                >
                                    <span>
                                        {subjects[s]}
                                        {busy(s) ? (
                                            <small>In Prüfung</small>
                                        ) : (
                                            active && <small>Bis Klasse {active.level} bestätigt</small>
                                        )}
                                    </span>
                                    <i aria-hidden="true">{checked && !busy(s) && <Check size={15} />}</i>
                                </button>
                            );
                        })}
                    </div>
                    <div className={styles.bottom}>
                        <button
                            className={styles.primary}
                            disabled={!selected.length || selected.some(busy)}
                            onClick={() => go("proof")}
                        >
                            {selected.length === 1
                                ? "Fach belegen"
                                : selected.length
                                  ? `${selected.length} Fächer belegen`
                                  : "Fächer belegen"}
                            <ArrowRight size={18} />
                        </button>
                    </div>
                </>
            )}
            {step === "proof" && (
                <>
                    {selected.length > 1 && <p>{selected.map((s) => subjects[s]).join(", ")}</p>}
                    <div className={styles.choices} role="group" aria-label="Nachweis">
                        <button
                            aria-pressed={method === "certificate"}
                            disabled={loading}
                            onClick={() => {
                                setMethod("certificate");
                                setError("");
                            }}
                        >
                            Zeugnis
                        </button>
                        <button
                            aria-pressed={method === "call"}
                            disabled={loading}
                            onClick={() => {
                                setMethod("call");
                                setError("");
                                setImage(undefined);
                            }}
                        >
                            Fachgespräch
                        </button>
                    </div>
                    {method === "certificate" ? (
                        <section className={styles.proof}>
                            <h2>Eine 1 oder 2 im Fach</h2>
                            <p>
                                Deine Freigabe reicht bis zur Klasse unter deiner. Mit einer 2 in Klasse 10
                                kannst du bis Klasse 9 helfen. Sie gilt ein Jahr ab dem Zeugnisdatum.
                            </p>
                            <p>
                                Zeige nur Name, Schule, Datum, Klasse und die gewählten Fächer mit Note.
                                Schwärze alles andere vor dem Hochladen.
                            </p>
                            {image && (
                                <Image
                                    className={styles.preview}
                                    width={600}
                                    height={300}
                                    unoptimized
                                    alt="Dein ausgewählter Zeugnisausschnitt"
                                    src={`data:image/jpeg;base64,${image}`}
                                />
                            )}
                            <label className={styles.upload}>
                                <FileUp size={21} />
                                {image ? "Bild ändern" : "Zeugnis auswählen"}
                                <input
                                    type="file"
                                    accept="image/jpeg,image/png,image/webp"
                                    disabled={loading}
                                    onChange={async (e) => {
                                        const file = e.target.files?.[0];
                                        e.target.value = "";
                                        if (!file) return;
                                        setLoading(true);
                                        setImage(undefined);
                                        setError("");
                                        try {
                                            setImage(await prepare(file));
                                        } catch {
                                            setError("image");
                                        } finally {
                                            setLoading(false);
                                        }
                                    }}
                                />
                            </label>
                            <small>
                                JPG, PNG oder WebP · bis 15 MB. Nur die zuständige Prüfstelle sieht dein Bild.
                                Nach der letzten Entscheidung wird es gelöscht.
                            </small>
                        </section>
                    ) : (
                        <div className={styles.booking}>
                            <label>
                                Nachhilfe bis
                                <select
                                    required
                                    disabled={loading}
                                    value={goal}
                                    onChange={(e) => setGoal(Number(e.target.value))}
                                >
                                    <option value={0} disabled>
                                        Klasse wählen
                                    </option>
                                    {levels.map((l) => (
                                        <option key={l} value={l}>
                                            Klasse {l}
                                        </option>
                                    ))}
                                </select>
                            </label>
                            <PreferredTime value={preferred} choose={choose} disabled={loading} />
                        </div>
                    )}
                    <button
                        disabled={loading || (method === "call" ? !goal || !preferred : !image)}
                        className={styles.primary}
                        onClick={() => submit()}
                    >
                        {loading
                            ? "Bitte warten …"
                            : method === "call"
                              ? "Gespräch anfragen"
                              : "Nachweis einreichen"}
                        <ArrowRight size={18} />
                    </button>
                </>
            )}
        </section>
    );
}
