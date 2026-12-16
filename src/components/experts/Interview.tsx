"use client";

import { useEffect, useState } from "react";
import { CalendarClock, ChevronLeft, ChevronRight, Video } from "lucide-react";
import { changeInterview } from "@/app/app-home/profile/experts/actions";
import type { ExpertRequest, Expertise } from "@/lib/experts";
import { berlinDay, dateRange, shiftDay, timesOn, sessionLength } from "../../../ops/web/slots.mjs";
import styles from "./Experts.module.css";

const format = new Intl.DateTimeFormat("de-DE", {
    dateStyle: "medium",
    timeStyle: "short",
    timeZone: "Europe/Berlin",
});
const berlin = (at: string) => format.format(new Date(at)) + " Uhr (Berlin)";

const weekday = new Intl.DateTimeFormat("de-DE", { weekday: "short", timeZone: "UTC" });
const dayLabel = new Intl.DateTimeFormat("de-DE", { dateStyle: "full", timeZone: "UTC" });

export function PreferredTime({
    value,
    choose,
    optional = false,
    exclude,
}: {
    value: string;
    choose: (x: string) => void;
    optional?: boolean;
    exclude?: string | null;
}) {
    const [now, setNow] = useState<number>();
    const [selected, setDay] = useState("");
    useEffect(() => {
        const tick = () => setNow(Date.now());
        const initial = setTimeout(tick, 0);
        const timer = setInterval(tick, 30000);
        return () => {
            clearTimeout(initial);
            clearInterval(timer);
        };
    }, []);
    if (!now) return <p>Termine werden geladen …</p>;
    const { min, max } = dateRange(now);
    const day = selected || (value && berlinDay(Date.parse(value))) || min;
    const week = Math.max(0, Math.floor((Date.parse(day) - Date.parse(min)) / 604800000));
    const first = shiftDay(min, week * 7);
    function move(next: string) {
        setDay(next);
        choose("");
    }
    const slots = timesOn(day, now);
    return (
        <fieldset className={styles.slot}>
            <legend>Wunschtermin{optional && " (optional)"}</legend>
            <p>Täglich ab 15 Uhr · 30 Minuten · Berliner Zeit</p>
            <div className={styles.days}>
                <button
                    type="button"
                    aria-label="Vorherige Woche"
                    disabled={!week}
                    onClick={() => move(shiftDay(first, -7))}
                >
                    <ChevronLeft size={17} />
                </button>
                {Array.from({ length: 7 }, (_, index) => {
                    const d = shiftDay(first, index);
                    return (
                        <button
                            key={d}
                            type="button"
                            aria-label={dayLabel.format(new Date(d))}
                            aria-pressed={d === day}
                            disabled={d > max || d < min}
                            onClick={() => d !== day && move(d)}
                        >
                            <span>{weekday.format(new Date(d)).replace(".", "")}</span>
                            {Number(d.slice(8))}
                        </button>
                    );
                })}
                <button
                    type="button"
                    aria-label="Nächste Woche"
                    disabled={shiftDay(first, 7) > max}
                    onClick={() => move(shiftDay(first, 7))}
                >
                    <ChevronRight size={17} />
                </button>
            </div>
            <div className={styles.dateCaption}>
                <strong>{dayLabel.format(new Date(day))}</strong>
                {value && optional && (
                    <button type="button" className={styles.text} onClick={() => choose("")}>
                        Löschen
                    </button>
                )}
            </div>
            <div className={styles.hours} role="group" aria-label="Beginn auswählen">
                {slots.map((slot) => (
                    <button
                        type="button"
                        key={slot.value}
                        aria-pressed={value === slot.value}
                        disabled={slot.start === Date.parse(exclude || "")}
                        onClick={() => choose(slot.value)}
                    >
                        {slot.label}
                    </button>
                ))}
            </div>
            {(!slots.length || (value && !slots.some((slot) => slot.value === value))) && (
                <small>Dieser Termin ist vergangen. Wähle eine neue Uhrzeit.</small>
            )}
        </fieldset>
    );
}

export function Interview({
    request,
    allowed,
    updated,
}: {
    request: ExpertRequest;
    allowed: boolean;
    updated: (next: Expertise, message: string) => void;
}) {
    const { id, callAt, proposalAt, meetingId, booking, attended } = request;
    const [mode, setMode] = useState<"change" | "cancel">();
    const [preferred, choose] = useState("");
    const [busy, setBusy] = useState(false);
    const [now, setNow] = useState<number>();
    useEffect(() => {
        const update = () => setNow(Date.now());
        const initial = setTimeout(update, 0);
        const timer = setInterval(update, 10000);
        return () => {
            clearInterval(timer);
            clearTimeout(initial);
        };
    }, []);
    const starts = callAt ? Date.parse(callAt) : 0;
    const expired = !!starts && !!now && now >= starts + sessionLength;
    const open = !!now && !!starts && now >= starts - 600000 && !expired;
    const booked = !!callAt && !!meetingId;
    async function send(action: Parameters<typeof changeInterview>[0]) {
        if (busy) return;
        setBusy(true);
        try {
            const result = await changeInterview(action, {
                id,
                meetingId,
                proposalAt: mode === "change" && preferred ? preferred : undefined,
            });
            if (!result.error) {
                setMode(undefined);
                choose("");
            }
            updated(
                result,
                action === "cancel_meeting"
                    ? "Termin abgesagt. Dein Antrag bleibt offen."
                    : action === "confirm"
                      ? "Termin bestätigt."
                      : "Terminwunsch gesendet. Wir melden uns per E-Mail.",
            );
        } catch {
            updated({ error: "unavailable" }, "");
        } finally {
            setBusy(false);
        }
    }
    return (
        <div className={styles.interview}>
            {booking === "cancelled" && <p>Termin abgesagt. Dein Antrag bleibt offen.</p>}
            {booking === "missed" && <p>Gespräch verpasst. Schlage einen neuen Termin vor.</p>}
            {booked && (
                <strong>
                    <Video size={17} aria-hidden />
                    {berlin(callAt)}
                </strong>
            )}
            {proposalAt && (
                <p>
                    {now && Date.parse(proposalAt) <= now ? "Wunsch vergangen" : "Dein Wunsch"} ·{" "}
                    {berlin(proposalAt)}
                </p>
            )}
            {booked && !expired && !attended && !open && (
                <small>30 Minuten · Der Raum öffnet 10 Minuten vor Beginn.</small>
            )}
            {attended && <small>Wir melden uns nach der Prüfung per E-Mail.</small>}
            {expired && !attended && (
                <small>Ihr habt euch verpasst? Schlage uns einen neuen Termin vor.</small>
            )}
            {open && allowed && meetingId && (
                <a
                    className={styles.join}
                    href={"/app-home/meeting/" + meetingId}
                    target="_blank"
                    rel="noopener noreferrer"
                >
                    <Video size={17} /> Gespräch öffnen
                </a>
            )}
            {!attended && !mode && (
                <div className={styles.interviewActions}>
                    {booked && !expired && !open && booking !== "confirmed" && allowed && (
                        <button disabled={busy} onClick={() => send("confirm")} className={styles.text}>
                            Bestätigen
                        </button>
                    )}
                    {allowed && (
                        <button className={styles.text} disabled={busy} onClick={() => setMode("change")}>
                            <CalendarClock size={16} />
                            {booked && !expired
                                ? "Verschieben"
                                : proposalAt
                                  ? "Wunsch ändern"
                                  : "Termin vorschlagen"}
                        </button>
                    )}
                    {booked && !expired && (
                        <button disabled={busy} onClick={() => setMode("cancel")}>
                            Termin absagen
                        </button>
                    )}
                </div>
            )}
            {mode && !attended && (
                <div className={styles.interview}>
                    {mode === "change" && (
                        <PreferredTime value={preferred} choose={choose} exclude={callAt ?? proposalAt} />
                    )}
                    <small>
                        {booked && !expired ? "Der bisherige Termin entfällt. " : ""}Dein Antrag bleibt offen.
                        {mode === "change" && " Das Team prüft deinen Vorschlag."}
                    </small>
                    <div className={styles.interviewActions}>
                        <button
                            disabled={busy || (mode === "change" && !preferred)}
                            className={styles.text}
                            onClick={() =>
                                send(mode === "cancel" ? "cancel_meeting" : booked ? "reschedule" : "propose")
                            }
                        >
                            {mode === "cancel" ? "Ja, Termin absagen" : "Wunsch senden"}
                        </button>
                        <button
                            disabled={busy}
                            onClick={() => {
                                choose("");
                                setMode(undefined);
                            }}
                        >
                            Abbrechen
                        </button>
                    </div>
                </div>
            )}
        </div>
    );
}
