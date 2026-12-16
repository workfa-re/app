"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import Image from "next/image";
import { useRouter } from "next/navigation";
import { ArrowLeft, ArrowRight, Check, ChevronRight, FileUp, Video } from "lucide-react";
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

type Step = "home" | "subjects" | "proof";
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
        if (loading) return;
        setLoading(true);
        setError("");
        try {
            const next = id
                ? await withdrawExpertise(id)
                : await saveExpertise({
                      subjects: selected,
                      method,
                      level: goal,
                      proposalAt: method === "call" && preferred ? preferred : undefined,
                      image: method === "certificate" ? image : undefined,
                  });
            if (next.error) {
                setError(next.error);
                return;
            }
            setLatest({ base: initial, value: next });
            go("home");
            setNotice(
                id
                    ? "Antrag zurückgezogen."
                    : method === "call"
                      ? "Anfrage eingegangen. Wir schicken dir den Termin per E-Mail und zeigen ihn hier an."
                      : "Dein Nachweis ist angekommen. Für jedes Fach bekommst du eine Entscheidung per E-Mail.",
            );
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
            setAnswerId(undefined);
            router.refresh();
        }
        activeStep.current?.focus();
    };
    const requestRow = (r: ExpertRequest) => {
        const status =
            r.status === "needs_info"
                ? "Antwort nötig"
                : r.status === "rejected"
                  ? r.withdrawn
                      ? "Zurückgezogen"
                      : "Nicht freigegeben"
                  : r.status === "approved"
                    ? "Abgelaufen"
                    : r.attended
                      ? "Gespräch geführt"
                      : r.callAt && !r.expired
                        ? r.booking === "confirmed"
                            ? "Termin bestätigt"
                            : "Termin prüfen"
                        : r.method === "call"
                          ? r.proposalAt
                              ? "Wunsch gesendet"
                              : "Termin offen"
                          : r.status === "reviewing"
                            ? "In Prüfung"
                            : "Eingegangen";
        const options = (
            <>
                {data.canSubmit &&
                    !busy(r.subject) &&
                    !rows.some(
                        (entry) =>
                            entry.subject === r.subject && entry.status === "needs_info" && entry.id !== r.id,
                    ) && (
                        <>
                            <button onClick={() => start(r)} className={styles.text}>
                                Nachweis einreichen
                            </button>
                            <button onClick={() => start(r, true)} className={styles.text}>
                                Gespräch anfragen
                            </button>
                        </>
                    )}
                {(pending(r) || r.status === "needs_info") &&
                    (confirmId === r.id ? (
                        <>
                            <button disabled={loading} onClick={() => submit(r.id)}>
                                Ja, zurückziehen
                            </button>
                            <button onClick={() => setConfirmId(undefined)}>Abbrechen</button>
                        </>
                    ) : (
                        <button onClick={() => setConfirmId(r.id)}>Antrag zurückziehen</button>
                    ))}
            </>
        );
        const attention = r.status === "needs_info" || (!!r.callAt && !r.attended);
        return (
            <details className={styles.request} key={r.id + status} open={attention}>
                <summary>
                    <span>
                        <strong>
                            {subjects[r.subject]}
                            {r.requested ? ` · bis Klasse ${r.requested}` : ""}
                        </strong>
                        <small>
                            {r.method === "call"
                                ? "Videogespräch"
                                : r.method === "certificate"
                                  ? "Zeugnis"
                                  : "Nachweis"}
                        </small>
                    </span>
                    <span className={attention ? styles.attention : undefined}>{status}</span>
                    <ChevronRight size={17} aria-hidden />
                </summary>
                <div className={styles.row}>
                    <div>
                        {r.method === "call" && pending(r) ? (
                            <Interview
                                key={r.meetingId ?? "pending"}
                                request={r}
                                allowed={!!data.canSubmit}
                                updated={update}
                            />
                        ) : null}
                        {r.createdAt && <small>Eingereicht am {until(r.createdAt)}</small>}
                        {r.feedback && r.status !== "approved" && !r.withdrawn && (
                            <p className={styles.reply}>{r.feedback}</p>
                        )}
                        {r.status === "needs_info" &&
                            data.canSubmit &&
                            (answerId !== r.id ? (
                                <button className={styles.text} onClick={() => setAnswerId(r.id)}>
                                    Antworten
                                </button>
                            ) : (
                                <form
                                    className={styles.answer}
                                    onSubmit={async (event) => {
                                        event.preventDefault();
                                        const message = String(
                                            new FormData(event.currentTarget).get("message") ?? "",
                                        );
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
                            ))}
                    </div>
                    <div className={styles.options} hidden={r.status === "needs_info" && answerId === r.id}>
                        {pending(r) || r.status === "needs_info" ? (
                            <details className={styles.more}>
                                <summary>
                                    Weitere Optionen <ChevronRight size={15} aria-hidden />
                                </summary>
                                {options}
                            </details>
                        ) : (
                            options
                        )}
                    </div>
                </div>
            </details>
        );
    };
    const problem = error || data.error;
    return (
        <section className={styles.page}>
            {step === "home" ? (
                <Link className={styles.back} href="/app-home/profile">
                    <ArrowLeft size={17} />
                    Profil
                </Link>
            ) : (
                <button
                    type="button"
                    className={styles.back}
                    disabled={loading}
                    onClick={() => go(step === "proof" ? "subjects" : "home")}
                >
                    <ArrowLeft size={17} />
                    {step === "proof" ? "Fächer ändern" : "Expertenbereich"}
                </button>
            )}
            <h1 ref={activeStep} tabIndex={-1}>
                {step === "home"
                    ? "Expertenbereich"
                    : step === "subjects"
                      ? "Welche Fächer liegen dir?"
                      : "Dein Nachweis"}
            </h1>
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
                            <small className={styles.available}>
                                {earned.length ? "JobBridge · Expertenprogramm" : "Jetzt verfügbar"}
                            </small>
                            <h2>{earned.length ? "Auszeichnung für Nachhilfe" : "Nachhilfe"}</h2>
                            {earned.length ? (
                                <ul className={styles.credentials}>
                                    {earned.map((r) => (
                                        <li key={r.id}>
                                            <strong>
                                                {subjects[r.subject]} · bis Klasse {r.level}
                                            </strong>
                                            <small>
                                                {r.grantedOn
                                                    ? `Gültig vom ${until(r.grantedOn)} bis ${until(r.until!)}`
                                                    : `Gültig bis ${until(r.until!)}`}
                                            </small>
                                        </li>
                                    ))}
                                </ul>
                            ) : (
                                <p>
                                    Zeig uns per Zeugnis oder Videogespräch, was du kannst. Wähle aus{" "}
                                    {subjectIds.length} Schulfächern.
                                </p>
                            )}
                            {data.canSubmit ? (
                                <button className={styles.primary} onClick={() => start()}>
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
                        <Image
                            src="/illustrations/auszeichnung.svg"
                            unoptimized
                            alt=""
                            width="162"
                            height="170"
                        />
                    </section>
                    {waiting.length > 0 && (
                        <section>
                            <h2>Offene Anträge</h2>
                            {waiting.map(requestRow)}
                        </section>
                    )}
                    {past.length > 0 && (
                        <details className={styles.archive}>
                            <summary>
                                Abgeschlossene Anträge ({past.length}) <ChevronRight size={17} aria-hidden />
                            </summary>
                            {past.map(requestRow)}
                        </details>
                    )}
                    <p className={styles.outlook}>
                        Bald kannst du dich auch in weiteren Bereichen auszeichnen lassen und dich auf mehr
                        Jobs bewerben.
                    </p>
                </>
            )}
            {step === "subjects" && (
                <>
                    <p>Du kannst mehrere Fächer mit einem Zeugnis belegen.</p>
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
                    <p>{selected.map((s) => subjects[s]).join(" · ")}</p>
                    <div className={styles.choices}>
                        <button
                            aria-pressed={method === "certificate"}
                            disabled={loading}
                            onClick={() => {
                                setMethod("certificate");
                                setError("");
                            }}
                        >
                            <FileUp size={21} />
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
                            <Video size={21} />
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
                        <section className={styles.proof}>
                            <h2>Dein Videogespräch</h2>
                            <p>
                                Noten sind nicht alles. Zeig uns im Gespräch, wie du eine Aufgabe erklären
                                würdest.
                            </p>
                            <label>
                                Bis zu welcher Klasse möchtest du helfen?
                                <select value={goal} onChange={(e) => setGoal(Number(e.target.value))}>
                                    <option value={0}>Klasse wählen</option>
                                    {levels.map((l) => (
                                        <option key={l} value={l}>
                                            Klasse {l}
                                        </option>
                                    ))}
                                </select>
                            </label>
                            <PreferredTime value={preferred} choose={choose} optional />
                            <small>
                                Wir bestätigen deinen Wunsch oder schlagen eine andere Zeit vor. Du bekommst
                                eine E-Mail und findest ihn hier im Profil.
                            </small>
                        </section>
                    )}
                    <button
                        disabled={loading || (method === "call" ? !goal : !image)}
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
                    {method === "certificate" && (
                        <button
                            className={styles.text}
                            disabled={loading}
                            onClick={() => {
                                setImage(undefined);
                                setMethod("call");
                                setError("");
                            }}
                        >
                            Dein Videogespräch
                            <ChevronRight size={16} />
                        </button>
                    )}
                </>
            )}
        </section>
    );
}
