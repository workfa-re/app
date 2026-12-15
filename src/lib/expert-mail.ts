import { renderEmail } from "@/lib/mail-layout.mjs";
import { isSubject, subjects, type Subject } from "@/lib/experts";

export type ExpertMessage = {
    id: string;
    lease: string;
    email: string;
    event: string;
    subjects: Subject[];
    at?: string | null;
    until?: string | null;
    level?: number | null;
};

const date = new Intl.DateTimeFormat("de-DE", { dateStyle: "long", timeZone: "UTC" });
const when = new Intl.DateTimeFormat("de-DE", {
    dateStyle: "full",
    timeStyle: "short",
    timeZone: "Europe/Berlin",
});
const escape = (x: string) =>
    x
        .replaceAll("&", "&amp;")
        .replaceAll("<", "&lt;")
        .replaceAll(">", "&gt;")
        .replaceAll('"', "&quot;")
        .replaceAll("'", "&#39;");

export function expertLetter(m: ExpertMessage) {
    if (!m.subjects.length || !m.subjects.every(isSubject)) throw Error("subject");
    const topic = new Intl.ListFormat("de").format(m.subjects.map((id) => subjects[id]));
    const scope = m.level ? `${topic} bis Klasse ${m.level}` : topic;
    const slot = m.at ? when.format(new Date(m.at)) + " Uhr (Berlin)" : "";
    const action = "Zum Expertenbereich";
    const url = "https://app.jobbridge.app/?authMode=signin&redirectTo=%2Fapp-home%2Fprofile%2Fexperts";
    let heading: string, body: string;
    let notice = "Alle Anträge und Rückmeldungen findest du in deinem JobBridge-Profil.";
    switch (m.event) {
        case "approved":
            if (!m.until || !m.level) throw Error("scope");
            heading = `Du bist jetzt Experte für ${topic}`;
            body = `Dein Nachweis wurde anerkannt. Du kannst dich ab jetzt auf Nachhilfe in ${scope} bewerben. Deine Freigabe gilt bis zum ${date.format(new Date(m.until))}.`;
            break;
        case "submitted":
            heading = "Dein Antrag ist eingegangen";
            body = `Danke für deinen Nachweis für ${topic}. Wir prüfen jedes Fach einzeln. Sobald es eine Entscheidung oder eine Rückfrage gibt, schreiben wir dir.`;
            break;
        case "requested":
        case "propose":
        case "reschedule":
            heading = m.event === "requested" ? "Gespräch angefragt" : "Terminwunsch eingegangen";
            body =
                (m.event === "reschedule" ? "Der bisherige Termin entfällt. " : "") +
                `Wir haben deine Anfrage für ${scope} erhalten.${slot ? "\n\nDein Wunsch ist " + slot + "." : ""} Wir melden uns, sobald der Termin feststeht.`;
            break;
        case "schedule":
        case "changed":
        case "reminder":
        case "confirm":
            if (!slot) throw Error("appointment");
            heading = {
                schedule: "Dein Videogespräch",
                changed: "Dein neuer Termin",
                reminder: "Dein Gespräch beginnt bald",
                confirm: "Dein Termin ist bestätigt",
            }[m.event];
            body = `Nachhilfe in ${scope}\n${slot} · 30 Minuten\n\nÖffne den Expertenbereich mit deinem JobBridge-Konto. Ab zehn Minuten vor Beginn kannst du dem Gespräch dort beitreten.`;
            notice =
                "Du kannst den Termin im Expertenbereich verschieben oder absagen. Dein Antrag bleibt dabei erhalten.";
            break;
        case "missed":
        case "cancel_meeting":
            heading = m.event === "missed" ? "Gespräch verpasst" : "Termin abgesagt";
            body = `Der Termin für ${topic} ist aufgehoben. Dein Antrag bleibt offen. Im Expertenbereich kannst du uns einen neuen Termin vorschlagen.`;
            break;
        case "needs_info":
            heading = "Wir haben eine Rückfrage";
            body = `Für ${topic} brauchen wir noch eine Angabe von dir. Lies die Rückmeldung in deinem Profil und reiche einen neuen Nachweis ein oder frage ein Gespräch an.`;
            break;
        case "rejected":
            heading = "Dein Antrag für " + topic;
            body =
                "Diesmal konnten wir deinen Antrag nicht freigeben. Du kannst einen neuen Nachweis einreichen oder uns dein Wissen im Videogespräch zeigen.";
            break;
        case "withdraw":
            heading = "Antrag zurückgezogen";
            body = `Dein Antrag für ${topic} wurde zurückgezogen. Ein geplanter Gesprächstermin entfällt. Du kannst jederzeit einen neuen Antrag stellen.`;
            break;
        case "reopen":
            heading = "Dein Antrag wird erneut geprüft";
            body = `Wir prüfen deinen Antrag für ${topic} noch einmal. Eine frühere Freigabe aus diesem Antrag pausiert während der Prüfung.`;
            break;
        default:
            throw Error("event");
    }
    const subject =
        (m.event === "approved"
            ? "Nachhilfe freigegeben · " + scope
            : heading + (heading.includes(topic) || m.subjects.length > 1 ? "" : " · " + topic)) + " · JobBridge";
    return {
        subject,
        messageId: `<expert-${m.id}@jobbridge.team>`,
        text: [heading, body, action + "\n" + url, notice, "Dein JobBridge-Team", "support@jobbridge.team"].join(
            "\n\n",
        ),
        html: renderEmail({
            subject: escape(subject),
            preview: escape(heading),
            heading: escape(heading),
            body: escape(body).replaceAll("\n", "<br>"),
            action,
            href: escape(url),
            notice: escape(notice),
        }),
    };
}
