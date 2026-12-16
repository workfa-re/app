import { APP_ORIGIN } from "@/lib/app-origin";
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
    feedback?: string | null;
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

export function expertLetter(m: ExpertMessage, sample = false) {
    if (!m.subjects.length || !m.subjects.every(isSubject)) throw Error("subject");
    const topic = new Intl.ListFormat("de").format(m.subjects.map((id) => subjects[id]));
    const scope = m.level ? `${topic} bis Klasse ${m.level}` : topic;
    const slot = m.at ? when.format(new Date(m.at)) + " Uhr (Berlin)" : "";
    const action =
        m.event === "needs_info"
            ? "Jetzt antworten"
            : m.event === "approved"
              ? "Deine Auszeichnung ansehen"
              : "Zum Expertenbereich";
    const url = `${APP_ORIGIN}/?authMode=signin&redirectTo=%2Fapp-home%2Fprofile%2Fexperts`;
    let heading: string, body: string;
    let award = "";
    let detail = "";
    let notice = "Deine Anträge findest du im Expertenbereich deines JobBridge-Profils.";
    switch (m.event) {
        case "approved":
            if (!m.until || !m.level) throw Error("scope");
            heading = `Du bist jetzt Experte für ${topic}`;
            body = "Du hast es geschafft! Ab jetzt kannst du dich auf passende Nachhilfejobs bewerben.";
            award = "Gültig bis zum " + date.format(new Date(m.until));
            detail = `<tr><td style="padding:24px 0 8px"><table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr>
                <td width="86" valign="middle"><img src="cid:award@jobbridge.team" width="70" height="74" alt="" style="display:block"></td>
                <td valign="middle" class="ink" style="color:#0d233f;font-size:21px;line-height:26px;font-weight:625;letter-spacing:-.03em">${escape(scope)}<br>
                <span class="prose" style="color:#536273;font-size:15px;line-height:22px;font-weight:425;letter-spacing:0">${escape(award)}</span></td>
              </tr></table></td></tr>`;
            notice =
                "Wenn du später eine höhere Klasse unterrichten möchtest, kannst du jederzeit einen weiteren Nachweis einreichen.";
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
            heading = "Eine Frage zu deinem Antrag";
            body = `Für die Nachhilfe in ${topic} fehlt uns noch eine Angabe.`;
            notice = "Antworte direkt im Expertenbereich. Dort kannst du auch einen neuen Nachweis einreichen.";
            break;
        case "reply":
            heading = "Deine Antwort ist angekommen";
            body = `Danke für deine Nachricht zu ${topic}. Wir prüfen deinen Antrag weiter und melden uns bei dir.`;
            break;
        case "rejected":
            heading = "Dein Antrag für " + topic;
            body = "Wir können deinen Antrag für die Nachhilfe diesmal nicht freigeben.";
            notice = "Du kannst einen neuen Nachweis einreichen oder uns dein Wissen im Videogespräch zeigen.";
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
    const response = m.feedback?.trim();
    const label =
        m.event === "needs_info"
            ? "Unsere Frage"
            : m.event === "rejected"
              ? "Grund für die Ablehnung"
              : "Nachricht vom JobBridge-Team";
    if (response) {
        detail += `<tr><td style="padding:20px 0 12px"><p class="ink" style="margin:0 0 7px;font-size:15px;font-weight:600;color:#0d233f">${label}</p>
          <p class="prose" style="margin:0;color:#304155;line-height:26px;font-size:17px">${escape(response).replaceAll("\n", "<br>")}</p></td></tr>`;
    }
    if (sample) notice = "Das ist eine Testmail mit einem Beispiel. Dein Konto bleibt unverändert.";
    const subject =
        (sample ? "[Test] " : "") +
        (m.event === "approved"
            ? "Nachhilfe freigegeben · " + scope
            : heading + (heading.includes(topic) || m.subjects.length > 1 ? "" : " · " + topic)) +
        " · JobBridge";
    return {
        subject,
        messageId: `<expert-${m.id}@jobbridge.team>`,
        text: [
            heading,
            body,
            award && scope + "\n" + award,
            response && label + "\n" + response,
            action + "\n" + url,
            notice,
            "Dein JobBridge-Team",
            "support@jobbridge.team",
        ]
            .filter(Boolean)
            .join("\n\n"),
        html: renderEmail({
            detail,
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
