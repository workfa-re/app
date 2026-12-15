"use client";

import { useEffect, useState } from "react";
import { CalendarClock, Video } from "lucide-react";
import { changeInterview } from "@/app/app-home/profile/experts/actions";
import type { ExpertRequest, Expertise } from "@/lib/experts";
import styles from "./Experts.module.css";

const format = new Intl.DateTimeFormat("de-DE", {
    dateStyle: "medium",
    timeStyle: "short",
    timeZone: "Europe/Berlin",
});
const berlin = (at: string) => format.format(new Date(at)) + " Uhr (Berlin)";

export function PreferredTime({
    value,
    choose,
    optional = false,
}: {
    value: string;
    choose: (x: string) => void;
    optional?: boolean;
}) {
    return (
        <label className={styles.slot}>
            Wunschtermin in deiner Ortszeit{optional && " (optional)"}
            <input type="datetime-local" value={value} onChange={(e) => choose(e.target.value)} />
        </label>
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
    const expired = !!starts && !!now && now >= starts + 1800000;
    const open = !!now && !!starts && now >= starts - 600000 && !expired;
    const booked = !!callAt && !!meetingId;
    async function send(action: Parameters<typeof changeInterview>[0]) {
        if (busy) return;
        setBusy(true);
        try {
            const result = await changeInterview(action, {
                id,
                meetingId,
                proposalAt: mode === "change" && preferred ? new Date(preferred).toISOString() : undefined,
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
    const label = attended
        ? "Gespräch geführt"
        : expired
          ? "Termin vorbei"
          : booked
            ? booking === "confirmed"
                ? "Termin bestätigt"
                : "Termin vorgeschlagen"
            : booking === "cancelled"
              ? "Termin abgesagt · Antrag bleibt offen"
              : booking === "missed"
                ? "Gespräch verpasst"
                : booking === "reschedule"
                  ? "Neuer Termin angefragt"
                  : "Gespräch angefragt";
    return (
        <div className={styles.interview}>
            <p>{label}</p>
            {booked && (
                <strong>
                    <Video size={17} aria-hidden />
                    {berlin(callAt)}
                </strong>
            )}
            {proposalAt && <p>Dein Wunsch · {berlin(proposalAt)}</p>}
            {booked && !expired && !attended && !open && (
                <small>30 Minuten · Der Raum öffnet 10 Minuten vor Beginn.</small>
            )}
            {attended && <small>Wir melden uns nach der Prüfung per E-Mail.</small>}
            {expired && !attended && <small>Ihr habt euch verpasst? Schlage uns einen neuen Termin vor.</small>}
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
                    {mode === "change" && <PreferredTime value={preferred} choose={choose} />}
                    <small>
                        {booked && !expired ? "Der bisherige Termin entfällt. " : ""}Dein Antrag bleibt offen.
                        {mode === "change" && " Das Team bestätigt deinen neuen Termin."}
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
                        <button disabled={busy} onClick={() => setMode(undefined)}>
                            Abbrechen
                        </button>
                    </div>
                </div>
            )}
        </div>
    );
}
