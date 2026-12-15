"use client";

import { useState } from "react";
import { ArrowLeft, ChevronRight, Loader2, Settings2, Wallet } from "lucide-react";
import type { GuardianConnection, GuardianConsentInput } from "@/lib/guardian/types";
import { ProfileAvatar } from "@/components/profile/ProfileAvatar";
import { FamilyDialog } from "./FamilyDialog";
import { GuardianConsentReview } from "./GuardianForms";
import { GuardianPayoutAction } from "./GuardianPayouts";
import { FamilyRequests } from "./FamilyRequests";
import { GuardianChildOverview } from "./GuardianChildOverview";
import styles from "./Guardian.module.css";

export function guardianConnectionLabel(connection: GuardianConnection) {
    if (connection.status === "revoked") return "Verbindung gelöst";
    if (connection.status === "pending" || (connection.consentRequired && !connection.consented)) return connection.actorRole === "guardian" ? "Deine Zustimmung fehlt noch" : "Zustimmung deines Elternteils ausstehend";
    return connection.consentRequired ? "Elternfreigabe hinterlegt" : "Freiwillig verbunden";
}

function Connection({ connection, ownerId, provider, busy, onApprove, onRevoke }: {
    connection: GuardianConnection;
    ownerId?: string;
    provider?: boolean;
    busy: boolean;
    onApprove: (childId: string, input: GuardianConsentInput) => void;
    onRevoke: (id: string) => void;
}) {
    const [review, setReview] = useState(false);
    const [manage, setManage] = useState(false);
    const [payoutOpen, setPayoutOpen] = useState(false);
    const [childAccess, setChildAccess] = useState<"minor_jobs" | "profile_only" | "unavailable" | null>(null);
    const canApprove = connection.actorRole === "guardian" && connection.status !== "revoked" && connection.consentRequired && !connection.consented;
    const approvedMinor = connection.actorRole === "guardian" && connection.status === "active" && connection.consentRequired && connection.consented;
    const childOverview = connection.actorRole === "guardian" && connection.status === "active" && (!connection.consentRequired || connection.consented);
    const name = connection.name || (connection.actorRole === "guardian" ? "Dein Kind" : "Dein Elternteil");
    const payVisible = approvedMinor && childAccess !== "profile_only" && childAccess !== "unavailable";
    const showPay = payVisible && payoutOpen;
    return <li className={`${styles.relationship} ${styles.surface} ${styles.childCard}`}>
        {childOverview ? <div className={styles.jobsView} hidden={showPay}><GuardianChildOverview key={`${ownerId}:${connection.childId}`} ownerId={ownerId} childId={connection.childId} name={name} onAccess={setChildAccess}>
            {approvedMinor && ownerId && <FamilyRequests owner={ownerId} link={connection.id} child={false} name={name} provider={provider} />}
        </GuardianChildOverview></div>
            : <div className={styles.childHeading}><ProfileAvatar url={null} name={name} className={`${styles.childAvatar} ${styles.glass}`} /><div><h2>{name}</h2>{connection.status === "pending" || connection.consentRequired ? <p>{connection.status === "active" && connection.consented ? "Elternfreigabe aktiv" : guardianConnectionLabel(connection)}</p> : null}</div></div>}
        {ownerId && connection.actorRole === "child" && connection.status === "active" && connection.consented && connection.consentRequired &&
            <FamilyRequests key={ownerId} owner={ownerId} link={connection.id} child name={name} />}
        {canApprove && !review ? <button type="button" className={`${styles.action} ${styles.glass}`} onClick={() => setReview(true)} disabled={busy}>Zustimmung prüfen<ChevronRight size={16} aria-hidden="true" /></button> : null}
        {canApprove && review ? <div className={styles.stack}>
            <GuardianConsentReview busy={busy} invitation={{ direction: "child_to_guardian", minorRequired: true, childName: name, inviterName: null }} onConfirm={input => onApprove(connection.childId, input)} />
            <button type="button" className={styles.quiet} disabled={busy} onClick={() => setReview(false)}>Später entscheiden</button>
        </div> : null}
        {showPay && <div className={styles.stack}>
            <button type="button" className={styles.familyShortcut} onClick={() => setPayoutOpen(false)}>
                <ArrowLeft size={17} aria-hidden="true" />Zurück zu {name}
            </button>
            <GuardianPayoutAction childId={connection.childId} />
        </div>}
        {!showPay && !review && <div className={styles.memberActions}>
            {payVisible && <button type="button" className={styles.familyShortcut} onClick={() => setPayoutOpen(true)}>
                <Wallet size={17} aria-hidden="true" />JobBridge Pay
            </button>}
            <button type="button" className={styles.familyShortcut} disabled={busy} onClick={() => setManage(true)}>
                <Settings2 size={17} aria-hidden="true" />{connection.consentRequired && connection.consented ? "Freigabe" : "Verbindung"} verwalten
            </button>
        </div>}
        <FamilyDialog open={manage} onClose={() => setManage(false)} title={name} busy={busy}>
            {connection.consentRequired && connection.consented && <p className={styles.intro}>{connection.actorRole === "child"
                ? "Dein Elternteil sieht deine Jobs, Kontakte, Zahlungsübersicht und die letzten Ziffern deiner Bankverbindung. Deine Chats bleiben privat."
                : "Du siehst Jobs, Kontakte und die Zahlungsübersicht deines Kindes. Private Chats bleiben geschützt."}</p>}
            <p className={styles.intro}>Wenn du die Verbindung löst, endet auch eine erteilte Freigabe. Bestehende Aufträge bleiben bestehen.</p>
            <div className={styles.dialogChoices}>
                <button type="button" className={styles.familySecondary} disabled={busy} onClick={() => setManage(false)}>Abbrechen</button>
                <button type="button" className={styles.dangerAction} disabled={busy} onClick={() => { setManage(false); onRevoke(connection.id); }}>
                    {busy && <Loader2 size={16} className={styles.spinner} aria-hidden="true" />}Verbindung lösen
                </button>
            </div>
        </FamilyDialog>
    </li>;
}

export function GuardianConnections({ relationships, ownerId, provider, busy, onApprove, onRevoke }: {
    relationships: GuardianConnection[];
    ownerId?: string;
    provider?: boolean;
    busy: boolean;
    onApprove: (childId: string, input: GuardianConsentInput) => void;
    onRevoke: (id: string) => void;
}) {
    const visible = relationships.filter(connection => connection.status !== "revoked");
    return visible.length ? <ul className={styles.relationships}>{visible.map(connection => <Connection key={`${connection.id}:${connection.status}:${connection.consented}`} connection={connection} ownerId={ownerId} provider={provider} busy={busy} onApprove={onApprove} onRevoke={onRevoke} />)}</ul>
        : null;
}
