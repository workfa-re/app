import { canonicalAppOrigin } from "@/lib/app-origin";
import { renderEmail } from "@/lib/mail-layout.mjs";
import { familyPrice, familySubject, familyTime, type FamilyItem } from "./family-requests";

function escape(value: string) {
    return value.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;")
        .replaceAll('"', "&quot;").replaceAll("'", "&#39;");
}

function safeLink(value: string) {
    const url = new URL(value);
    if (url.protocol !== "https:" || url.username || url.password) throw new Error("invalid_link");
    return canonicalAppOrigin(url.origin) + url.pathname + url.search + url.hash;
}

type Letter = {
    heading: string; subject: string; body: string; notice: string;
    code?: string; action?: string; url?: string; personal?: string;
};

function letter({ heading, subject, body, notice, code, action, url, personal }: Letter) {
    if (url) url = safeLink(url);
    if (personal) personal = safeLink(personal);
    const extra = "Freigabe ansehen oder widerrufen";
    return {
        subject,
        text: [heading, body, code, url && `${action}\n${url}`, notice, personal && `${extra}\n${personal}`,
            "Dein JobBridge-Team", "support@jobbridge.team"].filter(Boolean).join("\n\n"),
        html: renderEmail({
            subject: escape(subject), preview: escape(heading), heading: escape(heading),
            body: escape(body).replaceAll("\n", "<br>"), code: !!code, tokenValue: code && escape(code),
            action: action && escape(action), href: url && escape(url),
            notice: escape(notice) + (personal ? `<br><br><a class="action" style="color:#1645c9" href="${escape(personal)}">${extra}</a>` : ""),
        }),
    };
}

export function codeLetter(code: string) {
    return letter({
        heading: "E-Mail bestätigen", subject: "Dein Bestätigungscode · JobBridge",
        body: "Gib diesen Code in der geöffneten Elternfreigabe ein. Er gilt zehn Minuten.", code,
        notice: "Teile den Code mit niemandem. Es wird kein Konto angelegt. Wenn du keinen Code angefordert hast, kannst du diese E-Mail ignorieren.",
    });
}

export function receiptLetter(receipt: string, linked?: { childName: string | null; familyUrl: string }) {
    return letter({
        heading: "Elternfreigabe erteilt", subject: "Deine Elternfreigabe · JobBridge",
        body: linked
            ? `Du hast die Elternfreigabe für ${linked.childName || "dein Kind"} erteilt. Dein Kind kann sich jetzt auf passende Jobs bewerben und mit Anbietern schreiben.`
            : "Du hast die Elternfreigabe für Bewerbungen und den Kontakt zu Anbietern altersgerechter, zulässiger Jobs erteilt. Es wurde kein Konto angelegt.",
        action: linked ? "Zur Familie" : "Freigabe verwalten", url: linked?.familyUrl || receipt,
        notice: "Du kannst die Freigabe jederzeit widerrufen. Behalte deinen persönlichen Link für dich. Die Freigabe gilt nicht für Buchungen oder Zahlungen.",
        personal: linked ? receipt : undefined,
    });
}

export function requestLetter(item: FamilyItem, familyUrl: string) {
    const heading = {
        pending: "Nachhilfe angefragt", approved: "Nachhilfe erlaubt", declined: "Anfrage abgelehnt",
        cancelled: "Anfrage zurückgezogen", revoked: "Erlaubnis widerrufen", expired: "Anfrage abgelaufen",
    }[item.status];
    const pending = item.status === "pending";
    const detail = pending ? "Dein Kind bittet dich um Erlaubnis für eine Nachhilfestunde."
        : item.status === "approved" ? "Dein Elternteil hat dir eine Nachhilfestunde erlaubt."
        : "Der Stand deiner Familienanfrage hat sich geändert.";
    return letter({
        heading, subject: `${heading} · JobBridge`,
        body: `${detail}\n\n${familySubject(item)}\n60 Minuten · höchstens ${familyPrice(item.cents)}`,
        action: pending ? "Anfrage prüfen" : "Zur Familie", url: familyUrl,
        notice: (pending ? `Du kannst bis ${familyTime(item.expires)} Uhr im Familienkonto erlauben oder ablehnen. `
            : item.status === "approved" ? `Die Erlaubnis gilt bis ${familyTime(item.expires)} Uhr. ` : "") +
            "Es wurde nichts gebucht oder bezahlt. Den aktuellen Stand siehst du im Familienbereich.",
    });
}
