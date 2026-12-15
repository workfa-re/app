"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { Dialog } from "@headlessui/react";
import { ArrowLeft, Send, Lock, AlertTriangle, CheckCircle2, WalletCards } from "lucide-react";
import { useRouter } from "next/navigation";
import styles from "./JobApplicationModal.module.css";
import { applyToJob } from "@/app/app-home/jobs/actions";
import { GuardianConsentModal } from "@/components/GuardianConsentModal";
import { endPerfMark, startPerfMark } from "@/lib/perf";
import type { GuardianStatus } from "@/lib/types";
import { getActivityConversationHref } from "@/lib/activity/navigation";
import { getRecipientSettingsHref } from "@/lib/payments/recipient-return-path";
import type { RecipientApplicationGate } from "@/lib/payments/recipient-types";

interface JobApplicationPanelProps {
    onLoading: (loading:boolean)=>void;
    onClose: () => void;
    jobTitle: string;
    jobId: string;
    canApply: boolean;
    guardianStatus: string;
    recipientGate?: RecipientApplicationGate | null;
}

export function JobApplicationPanel({ onLoading, onClose, jobTitle, jobId, canApply, guardianStatus, recipientGate }: JobApplicationPanelProps) {
    const router = useRouter();
    const [message, setMessage] = useState("");
    const [loading, setLoading] = useState(false);
    const [showGuardianModal, setShowGuardianModal] = useState(false);
    const [submissionOutcome, setSubmissionOutcome] = useState<{ href: string } | null>(null);
    const [error, setError] = useState<string | null>(null);
    const [serverRequiresPayout, setServerRequiresPayout] = useState(false);
    const [serverRequiresGuardian, setServerRequiresGuardian] = useState(false);
    const hasGuardianAccess = canApply && !serverRequiresGuardian;
    const needsPayout = hasGuardianAccess && (serverRequiresPayout || (recipientGate?.required === true && !recipientGate.ready));

    const handleClose = () => {
        if (loading) return;
        onClose();
        setSubmissionOutcome(null);
        setMessage("");
        setError(null);
        setServerRequiresPayout(false);
        setServerRequiresGuardian(false);
    };

    useEffect(() => {
        const frameId = requestAnimationFrame(() => {
            endPerfMark("job-apply-open");
        });
        return () => cancelAnimationFrame(frameId);
    }, []);

    const handleSubmit = async (e: React.FormEvent) => {
        e.preventDefault();

        if (!hasGuardianAccess) {
            setShowGuardianModal(true);
            return;
        }
        if (needsPayout) return;

        if (loading) return;
        onLoading(true);
        setLoading(true);
        setError(null);
        startPerfMark("job-apply-submit");

        const formData = new FormData();
        formData.append("message", message);
        formData.append("jobId", jobId);

        try {
            const result = await applyToJob(formData);
            endPerfMark("job-apply-submit");
            if (result.success) {
                const applicationId = result.application?.id;
                if (typeof applicationId !== "string" || !applicationId.trim()) {
                    setError("Das Gespräch konnte nicht geöffnet werden. Bitte lade deine Jobs erneut.");
                    return;
                }
                const href = getActivityConversationHref(applicationId);
                setSubmissionOutcome({ href });
                router.push(href);
            } else {
                if (result.code === "GUARDIAN_CONSENT_REQUIRED") {
                    setServerRequiresGuardian(true);
                    setShowGuardianModal(true);
                    return;
                }
                if (result.code === "RECIPIENT_SETUP_REQUIRED") setServerRequiresPayout(true);
                setError(result.error || "Ein unbekannter Fehler ist aufgetreten.");
            }
        } catch {
            endPerfMark("job-apply-submit");
            setError("Die Bewerbung konnte nicht gespeichert werden. Bitte versuche es erneut.");
        } finally {
            onLoading(false);
            setLoading(false);
        }
    };

    return (
        <>
            <div className={styles.application}>
                <button type="button" className={styles.back} onClick={handleClose} disabled={loading} autoFocus>
                    <ArrowLeft size={17} aria-hidden="true"/> Jobdetails
                </button>
                {submissionOutcome ? (
                    <div className={styles.success} role="status" aria-live="polite">
                        <div className={styles.successMark}>
                            <CheckCircle2 size={32} aria-hidden="true" />
                        </div>
                        <Dialog.Title as="h2" className={styles.title}>
                            Job für dich reserviert
                        </Dialog.Title>
                        <p className={styles.copy}>
                            Deine Bewerbung ist gespeichert. Das Gespräch mit dem Anbieter öffnet sich jetzt.
                        </p>
                        <Link href={submissionOutcome.href} className={styles.submit}>Gespräch öffnen</Link>
                    </div>
                ) : (
                    <>
                        <Dialog.Title
                            as="h2"
                            className={styles.title}
                        >
                            {needsPayout ? "Auszahlung einrichten" : "Deine Bewerbung"}
                        </Dialog.Title>
                        <p className={styles.jobTitle}>
                            {jobTitle}
                        </p>
                        {needsPayout && <p className={styles.copy}>Hinterlege dein Auszahlkonto. Danach kommst du zu diesem Job zurück und kannst dich bewerben.</p>}

                        {!hasGuardianAccess && (
                            <div className={styles.notice}>
                                <AlertTriangle className={styles.noticeIcon} size={18} />
                                <div className="text-sm">
                                    <h4 className={styles.noticeTitle}>Bestätigung & Jugendschutz</h4>
                                    <p className={styles.copy}>
                                        Du benötigst die Bestätigung eines Erziehungsberechtigten, bevor du dich bewerben kannst.
                                    </p>
                                </div>
                            </div>
                        )}

                        <form onSubmit={handleSubmit} className={styles.form}>
                            {hasGuardianAccess && !needsPayout && (
                                <div>
                                    <label htmlFor="message" className={styles.label}>
                                        Deine Nachricht (optional)
                                    </label>
                                    <textarea
                                        id="message"
                                        rows={5}
                                        className={styles.textarea}
                                        placeholder="Hallo, ich würde gerne helfen …"
                                        value={message}
                                        onChange={(e) => setMessage(e.target.value)}
                                    />
                                </div>
                            )}

                            {error && (
                                <p className={styles.error} role="alert">
                                    {error}
                                </p>
                            )}

                            <div className="pt-2">
                                {needsPayout ? <Link href={getRecipientSettingsHref(jobId)} className={styles.submit}>
                                    <WalletCards size={18} aria-hidden="true" />Auszahlkonto einrichten
                                </Link> :
                                <button
                                    type="submit"
                                    disabled={loading}
                                    className={styles.submit}
                                    onClick={(e) => {
                                        if (!hasGuardianAccess) {
                                            e.preventDefault();
                                            setShowGuardianModal(true);
                                        }
                                    }}
                                >
                                    {loading ? "Wird gespeichert..." : (
                                        <>
                                            {hasGuardianAccess ? <Send size={16} className="mr-2" /> : <Lock size={16} className="mr-2" />}
                                            {hasGuardianAccess ? "Bewerben und reservieren" : "Bestätigung starten"}
                                        </>
                                    )}
                                </button>
                                }
                            </div>
                        </form>
                    </>
                )}
            </div>
            <GuardianConsentModal
                isOpen={showGuardianModal}
                onClose={() => setShowGuardianModal(false)}
                guardianStatus={serverRequiresGuardian ? "pending" : guardianStatus as GuardianStatus}
            />
        </>
    );
}
