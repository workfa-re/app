"use client";

import Link from "next/link";
import { FamilyDialog } from "./FamilyDialog";
import { useId, useState, type FormEvent } from "react";
import { ArrowRight, ChevronRight, LockKeyhole, Loader2 } from "lucide-react";
import { FAMILY_DECLARATION_TEXT, GUARDIAN_DECLARATION_TEXT, GUARDIAN_DECLARATION_VERSION, type GuardianConsentInput, type GuardianInvitationPreview, type GuardianRelationshipType } from "@/lib/guardian/types";
import { guardianInitials } from "./guardian-client";
import styles from "./Guardian.module.css";

const relationLabels: Record<GuardianRelationshipType, string> = { mother: "Mutter", father: "Vater", legal_guardian: "Gesetzliche Vertretung" };

function Submit({ children, busy, disabled = false }: { children: React.ReactNode; busy: boolean; disabled?: boolean }) {
    return <button type="submit" className={`${styles.action} ${styles.primary} ${styles.glass}`} disabled={busy || disabled}>
        {busy ? <Loader2 size={17} className={styles.spinner} aria-hidden="true" /> : null}{children}
    </button>;
}

export function GuardianPrivacy({ children }: { children?: React.ReactNode }) {
    return <p className={styles.privacy}><LockKeyhole size={13} aria-hidden="true" /><span>{children || <><Link href="/legal/datenschutz" target="_blank" rel="noreferrer" prefetch={false}>Datenschutz</Link> · <Link href="/legal/impressum" target="_blank" rel="noreferrer" prefetch={false}>Impressum</Link> · <a href="mailto:support@jobbridge.team">Kontakt</a></>}</span></p>;
}

export function GuardianEmailForm({ email, codeSent, busy, resendAllowed = true, fixedEmail = false, onRequest, onVerify, onChangeEmail }: {
    email: string;
    codeSent: boolean;
    busy: boolean;
    resendAllowed?: boolean;
    fixedEmail?: boolean;
    onRequest: (email: string) => void;
    onVerify: (email: string, code: string) => void;
    onChangeEmail: () => void;
}) {
    function submit(event: FormEvent<HTMLFormElement>) {
        event.preventDefault();
        const form = new FormData(event.currentTarget);
        if (codeSent) onVerify(email, String(form.get("code") || "").trim());
        else onRequest(String(form.get("email") || "").trim());
    }
    return <>
        <h2>{codeSent ? "Schau in dein Postfach" : "Mit E-Mail fortfahren"}</h2>
        <p className={styles.intro}>{codeSent ? <>Öffne den Anmeldelink oder gib den Code aus der E-Mail an <strong>{email}</strong> ein.</> : fixedEmail ? "Bestätige deinen Zugang erneut per E-Mail." : "Bestätige deinen bestehenden Zugang per E-Mail."}</p>
        <form className={styles.form} onSubmit={submit}>
            {codeSent ? <label className={styles.field}>Anmeldecode
                <input key="code" name="code" type="text" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6,10}" minLength={6} maxLength={10} className={styles.code} placeholder="Code aus der E-Mail" required disabled={busy} />
            </label> : <label className={styles.field}>Deine E-Mail-Adresse
                <input key="email" name="email" type="email" autoComplete="email" defaultValue={email} placeholder="name@beispiel.de" required maxLength={254} readOnly={fixedEmail} disabled={busy} />
            </label>}
            <Submit busy={busy}>{busy ? codeSent ? "Code wird geprüft …" : "Code wird gesendet …" : codeSent ? "Code bestätigen" : "Anmeldecode senden"}</Submit>
        </form>
        {codeSent ? <div className={styles.actions}>
            {!fixedEmail ? <button type="button" className={styles.quiet} disabled={busy} onClick={onChangeEmail}>E-Mail ändern</button> : null}
            <button type="button" className={styles.quiet} disabled={busy || !resendAllowed} onClick={() => onRequest(email)}>{resendAllowed ? "Code erneut senden" : "Code versendet"}</button>
        </div> : null}
    </>;
}

export function GuardianProfileForm({ fullName, birthdate, busy, onComplete }: {
    fullName: string | null;
    birthdate: string | null;
    busy: boolean;
    onComplete: (data: { fullName: string; birthdate: string; adultConfirmed: true }) => void;
}) {
    const [confirmed, setConfirmed] = useState(false);
    function submit(event: FormEvent<HTMLFormElement>) {
        event.preventDefault();
        if (!confirmed || busy) return;
        const form = new FormData(event.currentTarget);
        onComplete({ fullName: String(form.get("fullName") || "").trim(), birthdate: String(form.get("birthdate") || ""), adultConfirmed: true });
    }
    return <>
        <h2>Deine Angaben</h2>
        <p className={styles.intro}>Dein Name und dein Geburtsdatum reichen für dein Elternkonto.</p>
        <form className={styles.form} onSubmit={submit}>
            <label className={styles.field}>Vollständiger Name<input name="fullName" autoComplete="name" defaultValue={fullName || ""} placeholder="Vor- und Nachname" minLength={3} maxLength={120} required disabled={busy} /></label>
            <label className={styles.field}>Geburtsdatum<input name="birthdate" type="date" autoComplete="bday" defaultValue={birthdate || ""} required disabled={busy} /></label>
            <label className={styles.consent}><input type="checkbox" checked={confirmed} onChange={event => setConfirmed(event.target.checked)} required disabled={busy} /><span>Ich bin volljährig und nutze diesen Zugang als Elternteil oder gesetzliche Vertretung.</span></label>
            <Submit busy={busy} disabled={!confirmed}>{busy ? "Elternkonto wird eingerichtet …" : "Elternkonto einrichten"}</Submit>
        </form>
        <p className={styles.fieldHint}>Eine Adresse und ein Anbieterprofil sind für den Elternzugang nicht erforderlich. Diese Angaben sind keine Ausweisprüfung.</p>
    </>;
}

export function guardianReviewCopy(invitation: Pick<GuardianInvitationPreview, "direction" | "minorRequired" | "childName" | "inviterName">) {
    const childAccepts = invitation.direction === "guardian_to_child";
    const required = invitation.minorRequired === true;
    if (childAccepts && required) return {
        title: "Mit deinem Elternteil verbinden",
        name: invitation.inviterName || "Dein Elternteil",
        subline: "Anschließend bestätigt dein Elternteil die Freigabe.",
        declaration: "Ich möchte mein JobBridge-Konto mit dieser Person verbinden. Die erforderliche Elternfreigabe wird anschließend von meinem Elternteil bestätigt.",
        checkbox: "Ich möchte mein JobBridge-Konto mit dieser Person verbinden.",
        scope: "Dein Elternteil bestätigt die erforderliche Freigabe anschließend im eigenen Zugang.",
        button: "Verbindung anfragen",
    };
    if (!required) return {
        title: "Familienverknüpfung",
        name: childAccepts ? invitation.inviterName || "Dein Elternteil" : invitation.childName || "Dein Kind",
        subline: "Freiwillig · Für Bewerbungen nicht erforderlich",
        declaration: FAMILY_DECLARATION_TEXT,
        checkbox: "Ich möchte diese freiwillige Familienverknüpfung herstellen.",
        scope: "Das ist keine Elternfreigabe. Private Chats und Zahlungsdaten bleiben getrennt.",
        button: "Familie verbinden",
    };
    return {
        title: "Deine Zustimmung",
        name: invitation.childName || "Dein Kind",
        subline: "",
        declaration: GUARDIAN_DECLARATION_TEXT,
        checkbox: `Ich darf ${invitation.childName || "mein Kind"} gesetzlich vertreten und erteile die Freigabe.`,
        scope: "Du kannst die Freigabe jederzeit für die Zukunft widerrufen.",
        button: "Freigabe erteilen",
    };
}

// Keep the signed text identical to the version recorded by the database.
export function DeclarationLink({ declaration, permission }: { declaration: string; permission: boolean }) {
    const [open, setOpen] = useState(false);
    return <>
        <button type="button" className={styles.explainLink} aria-haspopup="dialog" onClick={() => setOpen(true)}>
            {permission ? "Vollständige Erklärung" : "Erklärung zur Verbindung"}
        </button>
        <FamilyDialog open={open} onClose={() => setOpen(false)} title={permission ? "Elternfreigabe" : "Familienverbindung"}>
            {declaration.split(/(?<=\.) /).map(sentence => <p key={sentence} className={styles.intro}>{sentence}</p>)}
        </FamilyDialog>
    </>;
}

export type GuardianReviewProfile = { fullName: string; birthdate: string; adultConfirmed: true };
export function GuardianConsentReview({ invitation, busy, profile, onConfirm }: { invitation: Pick<GuardianInvitationPreview, "direction" | "minorRequired" | "childName" | "inviterName">; busy: boolean; profile?: { fullName: string | null; birthdate: string | null; adultEligible: boolean }; onConfirm: (input: GuardianConsentInput, profile?: GuardianReviewProfile) => void }) {
    const [accepted, setAccepted] = useState(false);
    const [relationshipType, setRelationshipType] = useState<GuardianRelationshipType | "">("");
    const scopeId = useId();
    const copy = guardianReviewCopy(invitation);
    const permission = invitation.direction === "child_to_guardian" && invitation.minorRequired;
    const completeProfile = invitation.direction === "child_to_guardian" && profile && (!profile.fullName || !profile.birthdate || !profile.adultEligible);
    function submit(event: FormEvent<HTMLFormElement>) {
        event.preventDefault();
        if (!accepted || !relationshipType || busy) return;
        const fields = new FormData(event.currentTarget);
        onConfirm({ accepted: true, declarationVersion: GUARDIAN_DECLARATION_VERSION, relationshipType }, completeProfile ? { fullName: String(fields.get("fullName") || "").trim(), birthdate: String(fields.get("birthdate") || ""), adultConfirmed: true } : undefined);
    }
    return <>
        {!permission && <h2>{copy.title}</h2>}
        <form className={`${styles.form} ${styles.review}`} onSubmit={submit}>
            <div className={styles.summary}><span className={styles.avatar} aria-hidden="true">{guardianInitials(copy.name)}</span><div><strong>{copy.name}</strong>{copy.subline && <span>{copy.subline}</span>}</div></div>
            {permission && <p className={styles.scope}>Dein Kind darf sich bewerben und mit Anbietern schreiben. Nachhilfe für dein Kind erlaubst du separat.</p>}
            {completeProfile ? <>
                <label className={styles.field}>Dein vollständiger Name<input name="fullName" autoComplete="name" placeholder="Vor- und Nachname" defaultValue={profile.fullName || ""} minLength={3} maxLength={120} required disabled={busy} /></label>
                <label className={styles.field}>Dein Geburtsdatum<input name="birthdate" type="date" autoComplete="bday" defaultValue={profile.birthdate || ""} required disabled={busy} /></label>
            </> : null}
            <label className={styles.field}>{invitation.direction === "guardian_to_child" ? "Die einladende Person ist" : "Deine Beziehung"}
                <select value={relationshipType} onChange={event => setRelationshipType(event.target.value as GuardianRelationshipType)} required disabled={busy}>
                    <option value="" disabled>Bitte auswählen</option>
                    {Object.entries(relationLabels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
                </select>
            </label>
            <div className={styles.consentGroup}>
                <label className={styles.consent}><input type="checkbox" checked={accepted} onChange={event => setAccepted(event.target.checked)} required disabled={busy} aria-describedby={scopeId} /><span>{completeProfile ? "Ich bin volljährig. " : ""}{copy.checkbox}</span></label>
                <p id={scopeId} className={styles.fieldHint}>{copy.scope}</p>
                <DeclarationLink declaration={copy.declaration} permission={!!permission} />
            </div>
            <Submit busy={busy} disabled={!accepted || !relationshipType}>{busy ? "Wird bestätigt …" : copy.button}</Submit>
        </form>
    </>;
}

export function GuardianSuccess({ pending, consentRequired, receiptUrl, receiptSent = false, receiptUnavailable = false, onContinue }: { pending: boolean; consentRequired: boolean; receiptUrl?: string | null; receiptSent?: boolean; receiptUnavailable?: boolean; onContinue: () => void }) {
    return <div className={styles.success} role="status">
        <p>{pending ? "Dein Elternteil bestätigt die Freigabe im eigenen Konto." : consentRequired ? "Dein Kind kann sich jetzt auf passende Jobs bewerben." : "Ihr seht die Verbindung jetzt in euren Familienkonten."}</p>
        {receiptUrl ? <p className={styles.fieldHint}>{receiptSent ? "Die Bestätigung wurde per E-Mail versendet." : "Der E-Mail-Versand ist unbestätigt. Du kannst deinen Beleg hier öffnen."}</p> : null}
        {receiptUnavailable ? <p className={styles.fieldHint}>E-Mail nicht verfügbar. Du kannst die Freigabe im Familienkonto widerrufen.</p> : null}
        <button type="button" className={`${styles.action} ${styles.primary} ${styles.glass}`} onClick={onContinue}>Zur Familienübersicht<ArrowRight size={16} aria-hidden="true" /></button>
        {receiptUrl && <Link href={receiptUrl} prefetch={false} className={styles.quiet}>Beleg und Widerruf<ChevronRight size={15} aria-hidden="true" /></Link>}
    </div>;
}
