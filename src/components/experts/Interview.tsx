"use client";

import { useEffect, useState, type ReactNode } from "react";
import { Video } from "lucide-react";
import { changeInterview } from "@/app/app-home/profile/experts/actions";
import type { ExpertRequest, Expertise } from "@/lib/experts";
import { available, berlinDay, dateRange, timesOn, sessionLength } from "../../../ops/web/slots.mjs";
import styles from "./Experts.module.css";

const format = new Intl.DateTimeFormat("de-DE", {
    day: "numeric",
    month: "long",
    hour: "2-digit",
    minute: "2-digit",
    timeZone: "Europe/Berlin",
});
const clock = { hour: "2-digit", minute: "2-digit" } as const;
const localTime = new Intl.DateTimeFormat("de-DE", clock);
const berlinTime = new Intl.DateTimeFormat("de-DE", { ...clock, timeZone: "Europe/Berlin" });
const differentZone = (at: number) => localTime.format(at) !== berlinTime.format(at);

function useNow() {
    const [now, setNow] = useState<number>();
    useEffect(() => {
        const update = () => setNow(Date.now());
        const initial = setTimeout(update, 0);
        const timer = setInterval(update, 10000);
        window.addEventListener("focus", update);
        return () => {
            window.removeEventListener("focus", update);
            clearTimeout(initial);
            clearInterval(timer);
        };
    }, []);
    return now;
}

export function PreferredTime({
    value,
    choose,
    exclude,
    disabled,
}: {
    value: string;
    choose: (x: string) => void;
    exclude?: string | null;
    disabled: boolean;
}) {
    const now = useNow();
    const [selected, setDay] = useState(() => (value ? berlinDay(Date.parse(value)) : ""));
    const range = now ? dateRange(now) : null;
    const validDay = range && selected >= range.min && selected <= range.max;
    const slots =
        now && validDay
            ? timesOn(selected, now).filter((slot) => slot.start !== Date.parse(exclude || ""))
            : [];
    const expired = !!now && !!value && !slots.some((slot) => slot.value === value);
    useEffect(() => {
        if (expired) choose("");
    }, [expired, choose]);

    return (
        <fieldset className={styles.slot} disabled={disabled || !range}>
            <legend>Wunschtermin</legend>
            <label>
                Datum
                <input
                    type="date"
                    required
                    value={selected}
                    min={range?.min}
                    max={range?.max}
                    onChange={(event) => {
                        setDay(event.target.value);
                        choose("");
                    }}
                />
            </label>
            <label>
                Uhrzeit{slots.length > 0 && differentZone(slots[0].start) ? " (Berlin)" : ""}
                <select
                    required
                    disabled={!slots.length}
                    value={value}
                    onChange={(e) => choose(e.target.value)}
                >
                    <option value="" disabled>
                        Wählen
                    </option>
                    {slots.map((slot) => (
                        <option key={slot.value} value={slot.value}>
                            {slot.label} Uhr
                        </option>
                    ))}
                </select>
            </label>
            {selected && range && !slots.length && (
                <small role="status">Bitte wähle einen anderen Tag.</small>
            )}
        </fieldset>
    );
}

export function Interview({
    request,
    allowed,
    updated,
    withdraw,
}: {
    request: ExpertRequest;
    allowed: boolean;
    updated: (next: Expertise, message: string) => void;
    withdraw: ReactNode;
}) {
    const { id, callAt, proposalAt, meetingId, booking, attended } = request;
    const [mode, setMode] = useState<"change" | "cancel">();
    const [preferred, choose] = useState("");
    const [busy, setBusy] = useState(false);
    const now = useNow();
    const starts = callAt ? Date.parse(callAt) : 0;
    const expired = !!request.expired || (!!starts && !!now && now >= starts + sessionLength);
    const open = !!now && !!starts && now >= starts - 600000 && !expired;
    const booked = !!callAt && !!meetingId;
    const time = callAt || proposalAt;
    const pastProposal = !!proposalAt && !!now && Date.parse(proposalAt) <= now;
    const canConfirm = booked && !expired && !open && booking !== "confirmed" && allowed;
    const canChange = allowed && !attended;
    const canCancel = booked && !expired && !attended;
    const changing = mode === "change" && canChange;
    const cancelling = mode === "cancel" && canCancel;

    function reset() {
        setMode(undefined);
        choose("");
    }
    async function send(action: Parameters<typeof changeInterview>[0]) {
        if (busy) return;
        if (changing && !available(preferred, Date.now())) {
            choose("");
            return;
        }
        setBusy(true);
        try {
            const result = await changeInterview(action, {
                id,
                meetingId,
                proposalAt: changing ? preferred : undefined,
            });
            if (!result.error) reset();
            updated(result, "");
        } catch {
            updated({ error: "unavailable" }, "");
        } finally {
            setBusy(false);
        }
    }

    function status() {
        if (attended) return "Gespräch geführt";
        if (booking === "missed" || expired) return "Termin verpasst";
        if (booking === "cancelled") return "Termin abgesagt";
        if (booked) return booking === "confirmed" ? "Bestätigt" : "Vorschlag vom Team";
        if (pastProposal) return "Neuer Termin nötig";
        return proposalAt ? "Dein Vorschlag" : "Termin offen";
    }
    return (
        <>
            {!changing && !cancelling && !busy && withdraw}
            <div className={styles.interview}>
                <p aria-live="polite">
                    {status()}
                    {time && !expired && !attended && !pastProposal && (
                        <time dateTime={time}>
                            {format.format(new Date(time))} Uhr
                            {now && differentZone(Date.parse(time)) ? " (Berlin)" : ""}
                        </time>
                    )}
                </p>
                {changing || cancelling ? (
                    <>
                        {changing && (
                            <PreferredTime value={preferred} choose={choose} exclude={time} disabled={busy} />
                        )}
                        {canCancel && (
                            <small>
                                {changing ? "Der bisherige Termin entfällt." : "Der Antrag bleibt offen."}
                            </small>
                        )}
                        <div className={styles.options}>
                            <button
                                disabled={busy || (changing && !preferred)}
                                className={styles.text}
                                onClick={() =>
                                    send(cancelling ? "cancel_meeting" : booked ? "reschedule" : "propose")
                                }
                            >
                                {cancelling ? "Ja, Termin absagen" : "Vorschlag senden"}
                            </button>
                            <button disabled={busy} onClick={reset}>
                                Abbrechen
                            </button>
                        </div>
                    </>
                ) : (
                    <div className={styles.options}>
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
                        {!attended && canConfirm && (
                            <button disabled={busy} onClick={() => send("confirm")} className={styles.text}>
                                Bestätigen
                            </button>
                        )}
                        {canChange && (
                            <button
                                className={canConfirm || open ? undefined : styles.text}
                                disabled={busy}
                                onClick={() => setMode("change")}
                            >
                                {canCancel
                                    ? "Verschieben"
                                    : proposalAt && !pastProposal
                                      ? "Termin ändern"
                                      : "Termin vorschlagen"}
                            </button>
                        )}
                        {canCancel && (
                            <button disabled={busy} onClick={() => setMode("cancel")}>
                                Termin absagen
                            </button>
                        )}
                    </div>
                )}
            </div>
        </>
    );
}
