"use client";

import Link from "next/link";
import { useSearchParams, useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { AlertCircle, ChevronRight, CircleUserRound, Loader2, LogOut, UserRoundPlus } from "lucide-react";
import { approveGuardianRelationship, completeGuardianProfile, getGuardianAccessContext, redeemGuardianInvitation, requestGuardianOtp, revokeGuardianRelationship, setGuardianAccessPassword, verifyGuardianOtp } from "@/app/guardian/access/actions";
import type { GuardianAccessContext, GuardianConsentInput, GuardianRedemptionResult } from "@/lib/guardian/types";
import { ageInBerlin } from "@/lib/age";
import { supabaseBrowser } from "@/lib/supabaseClient";
import { GuardianConsentModal } from "@/components/GuardianConsentModal";
import { FamilyDialog } from "./FamilyDialog";
import { FamilyInvitation } from "./FamilyInvitation";
import { GuardianAccountSettings, GuardianWorkspaceOffer, type GuardianPasswordInput } from "./GuardianAccount";
import { GuardianConnections } from "./GuardianConnections";
import { GuardianPayoutsProvider } from "./GuardianPayouts";
import { GuardianConsentReview, GuardianEmailForm, GuardianPrivacy, GuardianProfileForm, GuardianSuccess, type GuardianReviewProfile } from "./GuardianForms";
import { GuardianShell } from "./GuardianShell";
import { guardianAction } from "./guardian-client";
import styles from "./Guardian.module.css";
import { GuardianGuestEntry } from "./GuardianGuestEntry";

export type GuardianAccessStep = "email" | "password" | "profile" | "review" | "family" | "wrong_account" | "child_profile" | "unavailable";

export function guardianAccessStep(context: GuardianAccessContext, hasToken: boolean): GuardianAccessStep {
    if (!context.authenticated) return "email";
    if (hasToken && (!context.invitation || context.invitation.status !== "active")) return "unavailable";
    if (hasToken && context.invitation?.direction === "guardian_to_child") {
        if (context.viewer === "unconfigured") return "child_profile";
        if (context.viewer !== "child") return "wrong_account";
        return context.invitation.minorRequired === null ? "unavailable" : "review";
    }
    if (hasToken && context.viewer === "child") return "wrong_account";
    if (hasToken && context.invitation?.minorRequired === null) return "unavailable";
    if (hasToken && context.workspace.passwordConfigured === false && context.profile.adultEligible) return "password";
    if (context.viewer !== "child" && (!context.profile.fullName || !context.profile.birthdate || !context.profile.adultEligible)) return hasToken ? "review" : "profile";
    if (hasToken) return context.invitation?.minorRequired === null ? "unavailable" : "review";
    return "family";
}

function stageTitle(step: GuardianAccessStep | "loading", context: GuardianAccessContext | null) {
    if (step === "family") return "Deine Familie";
    if (step === "review") return context?.invitation?.direction === "guardian_to_child" ? "Eine Einladung für dich" : context?.invitation?.minorRequired ? "Elternfreigabe" : "Familie verbinden";
    if (step === "unavailable") return "Einladung nicht verfügbar";
    if (step === "wrong_account") return "Das passende Konto wählen";
    if (step === "child_profile") return "Dein JobBridge-Profil";
    return "Deine Familie";
}

export function GuardianLoading() {
    return <GuardianShell title="Deine Familie"><div className={styles.surface}><p className={styles.loading} role="status"><Loader2 size={18} className={styles.spinner} aria-hidden="true" />Zugang wird geladen …</p></div></GuardianShell>;
}

export function GuardianAccessRoute() {
    const params = useSearchParams();
    const token = params.get("token");
    const returnChildId = params.get("recipientHosted") === "returned" ? params.get("childId") : null;
    return <GuardianAccess key={token || "family"} token={token} returnChildId={returnChildId} />;
}

function GuardianAccess({ token, returnChildId }: { token: string | null; returnChildId: string | null }) {
    const router = useRouter();
    const [context, setContext] = useState<GuardianAccessContext | null>(null);
    const [loading, setLoading] = useState(true);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const [codeSent, setCodeSent] = useState(false);
    const [resendAllowed, setResendAllowed] = useState(true);
    const [success, setSuccess] = useState<Extract<GuardianRedemptionResult, { success: true }> | null>(null);
    const [accountOpen, setAccountOpen] = useState(false);
    const [showInvite, setShowInvite] = useState(false);
    const [reauthenticating, setReauthenticating] = useState(false);
    const [passwordNotice, setPasswordNotice] = useState<string | null>(null);
    const [receiptUrl, setReceiptUrl] = useState<string | null>(null);
    const receipts = useRef(new Map<string, string>());
    const mounted = useRef(false);
    const inFlight = useRef(false);
    const loadGeneration = useRef(0);
    const ownerEpoch = useRef(0);
    const ownerId = useRef<string | null>(null);
    const resendTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

    const load = useCallback(async () => {
        const request = ++loadGeneration.current;
        try {
            const result = await guardianAction(() => getGuardianAccessContext(token || undefined));
            if (!mounted.current || request !== loadGeneration.current) return;
            if (result.ok) {
                if (ownerId.current !== result.context.userId) {
                    ++ownerEpoch.current;
                    setSuccess(null); setReceiptUrl(null); receipts.current.clear(); setShowInvite(false); setAccountOpen(false); setCodeSent(false); setReauthenticating(false); setPasswordNotice(null);
                }
                ownerId.current = result.context.userId;
                setContext(result.context); setError(null);
            }
            else { setContext(null); setError(result.error); }
        } catch { if (mounted.current && request === loadGeneration.current) { setContext(null); setError("Der Zugang konnte nicht geladen werden. Bitte versuche es erneut."); } }
        finally { if (mounted.current && request === loadGeneration.current) setLoading(false); }
    }, [token]);

    useEffect(() => {
        const generation = loadGeneration;
        const epoch = ownerEpoch;
        mounted.current = true;
        void Promise.resolve().then(load);
        const { data: { subscription } } = supabaseBrowser.auth.onAuthStateChange((event, session) => {
            const changedOwner = event === "SIGNED_IN" && session?.user.id !== ownerId.current;
            if (event !== "SIGNED_OUT" && !changedOwner) return;
            ++ownerEpoch.current; ++loadGeneration.current;
            ownerId.current = null;
            setContext(null); setSuccess(null); setReceiptUrl(null); receipts.current.clear(); setShowInvite(false); setAccountOpen(false); setCodeSent(false); setReauthenticating(false); setPasswordNotice(null); setError(null); setLoading(true);
            // Avoid running another auth request while Supabase dispatches its event.
            void Promise.resolve().then(load);
        });
        return () => { mounted.current = false; ++generation.current; ++epoch.current; subscription.unsubscribe(); if (resendTimer.current) clearTimeout(resendTimer.current); };
    }, [load]);

    useEffect(() => {
        if (!context?.authenticated || context.invitation?.status !== "redeemed") return;
        const receipt = new URLSearchParams(window.location.hash.slice(1)).get("receipt");
        if (receipt && /^[a-f0-9]{64}$/.test(receipt)) router.replace(`/guardian/permission#receipt=${receipt}`);
    }, [context, router]);

    function prepareReceipt(scope: string) {
        const saved = receipts.current.get(scope);
        if (saved) return saved;
        const location = new URL(window.location.href);
        const fragment = new URLSearchParams(location.hash.slice(1));
        const previous = fragment.get("receipt");
        const receipt = fragment.get("scope") === scope && previous && /^[a-f0-9]{64}$/.test(previous)
            ? previous : Array.from(crypto.getRandomValues(new Uint8Array(32)), byte => byte.toString(16).padStart(2, "0")).join("");
        receipts.current.set(scope, receipt);
        // Survives a lost response without putting the receipt in HTTP URLs or storage.
        location.hash = new URLSearchParams({ receipt, scope }).toString();
        window.history.replaceState(null, "", `${location.pathname}${location.search}${location.hash}`);
        return receipt;
    }

    async function run(action: () => Promise<void>) {
        if (inFlight.current) return;
        inFlight.current = true; setBusy(true); setError(null);
        try { await action(); }
        catch { if (mounted.current) setError("Der Vorgang konnte nicht bestätigt werden. Bitte prüfe den aktuellen Stand, bevor du es erneut versuchst."); }
        finally { inFlight.current = false; if (mounted.current) setBusy(false); }
    }

    async function request(emailInput: string) {
        await run(async () => {
            const epoch = ownerEpoch.current;
            const result = await guardianAction(() => requestGuardianOtp({ email: emailInput, ...(token ? { token } : {}), ...(reauthenticating ? { reauthenticate: true } : {}) }));
            if (!mounted.current || epoch !== ownerEpoch.current) return;
            if (!result.ok) { setError(result.error); return; }
            setCodeSent(true); setResendAllowed(false);
            if (resendTimer.current) clearTimeout(resendTimer.current);
            resendTimer.current = setTimeout(() => { if (mounted.current) setResendAllowed(true); }, 60_000);
        });
    }

    async function verify(emailInput: string, code: string) {
        await run(async () => {
            const epoch = ownerEpoch.current;
            const result = await guardianAction(() => verifyGuardianOtp({ email: emailInput, code }));
            if (!mounted.current || epoch !== ownerEpoch.current) return;
            if (!result.ok) { setError(result.error); return; }
            setLoading(true); setCodeSent(false);
            if (reauthenticating) { setReauthenticating(false); setPasswordNotice("Dein Zugang ist bestätigt. Du kannst jetzt dein Passwort speichern."); }
            await load();
        });
    }

    async function savePassword(input: GuardianPasswordInput) {
        await run(async () => {
            const epoch = ownerEpoch.current;
            setPasswordNotice(null);
            const result = await guardianAction(() => setGuardianAccessPassword(input));
            if (!mounted.current || epoch !== ownerEpoch.current) return;
            if (!result.ok) { setError(result.error); return; }
            setPasswordNotice("Dein Passwort ist gespeichert. Du kannst dich auch damit anmelden.");
            await load();
        });
    }

    async function complete(data: { fullName: string; birthdate: string; adultConfirmed: true }) {
        await run(async () => {
            const epoch = ownerEpoch.current;
            const result = await guardianAction(() => completeGuardianProfile(data));
            if (!mounted.current || epoch !== ownerEpoch.current) return;
            if (!result.ok) { setError(result.error); return; }
            await load();
        });
    }

    async function confirm(input: GuardianConsentInput, profile?: GuardianReviewProfile) {
        if (!token) return;
        await run(async () => {
            const epoch = ownerEpoch.current;
            if (profile) {
                const completed = await guardianAction(() => completeGuardianProfile(profile));
                if (!mounted.current || epoch !== ownerEpoch.current) return;
                if (!completed.ok) { setError(completed.error); return; }
                // Existing passwordless family accounts finish their real
                // profile before the password guard can accept an update.
                if (context?.workspace.passwordConfigured === false) { await load(); return; }
            }
            const receipt = context?.invitation?.direction === "child_to_guardian" && context.invitation.minorRequired ? prepareReceipt(`invitation:${token}`) : undefined;
            const result = await guardianAction(() => redeemGuardianInvitation(token, input, receipt));
            if (!mounted.current || epoch !== ownerEpoch.current) return;
            if (!result.success) { setError(result.message); return; }
            setReceiptUrl(result.receiptReady && receipt ? `/guardian/permission#receipt=${receipt}` : null);
            setSuccess(result);
        });
    }

    async function approve(childId: string, input: GuardianConsentInput) {
        await run(async () => {
            const epoch = ownerEpoch.current;
            const receipt = prepareReceipt(`child:${childId}`);
            const result = await guardianAction(() => approveGuardianRelationship(childId, input, receipt));
            if (!mounted.current || epoch !== ownerEpoch.current) return;
            if (!result.ok) { setError(result.error); return; }
            setReceiptUrl(result.receiptReady ? `/guardian/permission#receipt=${receipt}` : null);
            setSuccess({ success: true, state: "linked", childId, consentRequired: context?.relationships.find(value => value.childId === childId)?.consentRequired === true,
                receiptReady: result.receiptReady, receiptSent: result.receiptSent });
        });
    }

    async function revoke(id: string) {
        await run(async () => {
            const epoch = ownerEpoch.current;
            const result = await guardianAction(() => revokeGuardianRelationship(id));
            if (!mounted.current || epoch !== ownerEpoch.current) return;
            if (!result.ok) { setError(result.error); return; }
            await load();
        });
    }

    async function signOut() {
        await run(async () => {
            await import("@/components/payments/recipient-connect-lifecycle")
                .then(({ logoutRecipientConnectSessions }) => logoutRecipientConnectSessions()).catch(() => undefined);
            const result = await supabaseBrowser.auth.signOut();
            if (result.error) { setError("Abmelden ist gerade nicht möglich. Bitte versuche es erneut."); return; }
            ++ownerEpoch.current; ++loadGeneration.current;
            ownerId.current = null;
            setContext(null); setSuccess(null); setReceiptUrl(null); receipts.current.clear(); setShowInvite(false); setAccountOpen(false); setCodeSent(false); setReauthenticating(false); setPasswordNotice(null);
            const destination = token ? `/guardian/access?token=${encodeURIComponent(token)}` : "/guardian/access";
            window.location.replace(`/?authMode=signin&redirectTo=${encodeURIComponent(destination)}`);
        });
    }

    const step = context ? guardianAccessStep(context, !!token) : "loading";
    const child = context?.viewer === "child";
    const age = ageInBerlin(context?.profile.birthdate);
    const minor = age !== null && age >= 14 && age < 18;
    const setupPath = token ? `/?authMode=signup&redirectTo=${encodeURIComponent(`/guardian/access?token=${token}`)}` : "/";
    const family = step === "family" && !success && !reauthenticating;
    const members = context?.relationships.some(r => r.status !== "revoked");
    const direction = child ? "child_to_guardian" : "guardian_to_child";
    const inviteAllowed = child || context?.workspace.passwordConfigured === true;
    const signOutButton = <button type="button" className={`${styles.quiet} ${styles.logout}`} disabled={busy} onClick={() => void signOut()}><LogOut size={16} aria-hidden="true" />Abmelden</button>;
    return <GuardianShell action={family && context?.authenticated ? <button className={styles.familyShortcut} type="button" onClick={() => setAccountOpen(true)}>
        <CircleUserRound size={19} aria-hidden="true" />Konto
    </button> : null}
        title={reauthenticating ? "Deinen Zugang bestätigen" : success ? success.state === "pending_guardian_confirmation" ? "Fast verbunden" : success.consentRequired ? "Elternfreigabe erteilt" : "Familie verbunden" : stageTitle(step, context)}
        illustrate={step === "review" && !success && !reauthenticating} wide={family} description={reauthenticating ? "Ein neuer E-Mail-Code schützt Änderungen an deinem Passwort." : undefined}>
        <div key={context?.userId || "signed-out"} className={`${family ? styles.familyWorkspace : styles.surface} ${styles.stack}`} aria-busy={busy || loading}>
            {context?.authenticated && !family && step !== "review" && !success ? <div className={styles.account}><div><strong>{context.profile.fullName || "Dein Zugang"}</strong><span>{context.email}</span></div>{signOutButton}</div> : null}
            {loading ? <p className={styles.loading} role="status"><Loader2 size={18} className={styles.spinner} aria-hidden="true" />Zugang wird geladen …</p>
                : reauthenticating && context?.authenticated ? <><GuardianEmailForm key="confirm-access" email={context.email || ""} codeSent={codeSent} busy={busy} resendAllowed={resendAllowed} fixedEmail onRequest={value => void request(value)} onVerify={(value, code) => void verify(value, code)} onChangeEmail={() => undefined} /><button type="button" className={styles.quiet} disabled={busy} onClick={() => { setReauthenticating(false); setCodeSent(false); setError(null); }}>Zurück zur Familie</button></>
                : success ? <GuardianSuccess pending={success.state === "pending_guardian_confirmation"} consentRequired={success.consentRequired} receiptUrl={receiptUrl} receiptSent={success.receiptSent} receiptUnavailable={success.receiptReady === false} onContinue={() => { receipts.current.clear(); router.replace("/guardian/access"); if (!token) { setSuccess(null); setReceiptUrl(null); void load(); } }} />
                : !context ? <><h2>Gerade nicht erreichbar</h2><button type="button" className={`${styles.action} ${styles.glass}`} onClick={() => { setLoading(true); void load(); }}>Erneut versuchen</button></>
                : step === "email" ? <GuardianGuestEntry token={token} />
                : step === "password" ? <><h2>Dein dauerhafter Familienzugang</h2><p className={styles.intro}>Lege ein Passwort fest. Danach meldest du dich überall mit deiner E-Mail-Adresse und diesem Passwort an.</p>{context.profile.adultEligible ? <GuardianAccountSettings requiredSetup email={context.email} passwordConfigured={false} busy={busy} notice={passwordNotice} onSavePassword={input => void savePassword(input)} onReauthenticate={() => { setReauthenticating(true); setCodeSent(false); setError(null); }} /> : <Link className={`${styles.action} ${styles.glass}`} href={`/auth/forgot-password?redirectTo=${encodeURIComponent(token ? `/guardian/access?token=${encodeURIComponent(token)}` : "/guardian/access")}`} prefetch={false}>Passwort einrichten</Link>}</>
                : step === "profile" ? <GuardianProfileForm key={context.email} fullName={context.profile.fullName} birthdate={context.profile.birthdate} busy={busy} onComplete={data => void complete(data)} />
                : step === "review" && context.invitation ? <GuardianConsentReview key={`${context.email}:${context.invitation.direction}`} invitation={context.invitation} profile={context.profile} busy={busy} onConfirm={(input, profile) => void confirm(input, profile)} />
                : step === "wrong_account" ? <><h2>Dieser Link ist für {context.invitation?.direction === "guardian_to_child" ? "dein Kind" : "dein Elternteil"}</h2><p className={styles.intro}>{context.invitation?.direction === "guardian_to_child" ? "Die Einladung wird im Konto der jobsuchenden Person angenommen." : "Schick den Link an deine Eltern. Nur sie oder deine gesetzliche Vertretung dürfen die Freigabe erteilen."}</p><button type="button" className={`${styles.action} ${styles.glass}`} disabled={busy} onClick={() => void signOut()}>Mit passendem Konto fortfahren</button></>
                : step === "child_profile" ? <><h2>Richte dein Profil ein</h2><p className={styles.intro}>Für diese Einladung brauchst du ein JobBridge-Profil als jobsuchende Person. Danach kannst du die Familienverbindung bestätigen.</p><Link href={setupPath} prefetch={false} className={`${styles.action} ${styles.glass}`}>Profil einrichten<ChevronRight size={16} aria-hidden="true" /></Link></>
                : step === "unavailable" ? <><h2>{context.invitation?.status === "redeemed" ? "Bereits angenommen" : "Bitte prüfe deinen Link"}</h2><p className={styles.intro}>{context.invitation?.status === "redeemed" ? "Diese Einladung wurde bereits angenommen. Deine eigenen Verbindungen findest du in der Familienübersicht." : "Die Einladung ist abgelaufen, wurde zurückgezogen oder kann nicht bestätigt werden. Bitte lass dir einen neuen Link senden."}</p><Link href="/guardian/access" prefetch={false} className={`${styles.action} ${styles.glass}`}>Zum Familienbereich</Link></>
                : step === "family" ? <>
                    {child && context.permission?.required && context.permission.granted && !context.relationships.some(r => r.status === "active" && r.consented) ?
                        <div><h2>Elternfreigabe aktiv</h2><p className={styles.fieldHint}>Über ein verknüpftes Familienkonto kannst du auch Nachhilfe anfragen.</p></div> : null}
                    <GuardianPayoutsProvider key={`${context.userId}:${context.relationships.map(value => `${value.id}:${value.consented}`).join("|")}`} ownerId={child ? null : context.userId} returnChildId={returnChildId}><GuardianConnections provider={context.workspace.access === "provider_complete"} ownerId={context.userId ?? undefined} relationships={context.relationships} busy={busy} onApprove={(id, input) => void approve(id, input)} onRevoke={id => void revoke(id)} /></GuardianPayoutsProvider>
                    {inviteAllowed && !members && <section className={`${styles.surface} ${styles.firstInvite}`}>
                        <h2>{child ? minor ? "Elternteil einladen" : "Familie verbinden" : "Kind einladen"}</h2>
                        <FamilyInvitation direction={direction} consentRequired={minor} />
                    </section>}
                    <div className={styles.familyBar}>
                        {members && inviteAllowed && <button type="button" className={styles.familyShortcut} onClick={() => setShowInvite(true)}>
                            <UserRoundPlus size={17} aria-hidden="true" />{child ? "Elternteil einladen" : "Kind einladen"}
                        </button>}
                        {child ? <Link href="/app-home/profile" prefetch={false} className={styles.familyShortcut}>Zum Profil<ChevronRight size={15} aria-hidden="true" /></Link>
                            : <GuardianWorkspaceOffer workspace={context.workspace} />}
                    </div>
                    {members && inviteAllowed && <GuardianConsentModal isOpen={showInvite} onClose={() => setShowInvite(false)} direction={direction} variant="add" consentRequired={minor} />}
                    {!child && context.workspace.passwordConfigured === false &&
                        <GuardianAccountSettings requiredSetup email={context.email} passwordConfigured={false} busy={busy} notice={passwordNotice} onSavePassword={input => void savePassword(input)} onReauthenticate={() => { setReauthenticating(true); setCodeSent(false); setError(null); }} />}
                    {passwordNotice && context.workspace.passwordConfigured && <p role="status">{passwordNotice}</p>}
                    <FamilyDialog open={accountOpen} onClose={() => setAccountOpen(false)} title="Dein Konto" busy={busy}>
                        <div className={styles.accountProfile}>
                            <strong>{context.profile.fullName}</strong>
                            <span>{context.email}</span>
                        </div>
                        {!child && context.workspace.passwordConfigured !== false &&
                            <GuardianAccountSettings email={context.email} passwordConfigured={context.workspace.passwordConfigured} busy={busy} notice={null} onSavePassword={input => void savePassword(input)} onReauthenticate={() => { setAccountOpen(false); setReauthenticating(true); setCodeSent(false); setError(null); }} />}
                        {signOutButton}
                        {error && <p role="alert" className={styles.error}>{error}</p>}
                    </FamilyDialog>
                </> : null}
            {error ? <div className={styles.error} role="alert"><AlertCircle size={17} aria-hidden="true" /><p>{error}</p></div> : null}
        </div>
        {context?.authenticated && step === "review" && !success && <div className={styles.switchAccount}>
            <span>Angemeldet als {context.email}</span>
            <button type="button" className={styles.quiet} disabled={busy} onClick={() => void signOut()}>Konto wechseln</button>
        </div>}
        <GuardianPrivacy />
    </GuardianShell>;
}
