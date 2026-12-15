"use client";

import { useEffect, useRef, useState, useTransition, type FormEvent, type ReactNode } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { Check, ChevronRight, Eye, Loader2, LockKeyhole, Pencil, ShieldCheck, Users } from "lucide-react";
import Link from "next/link";
import { cn } from "@/lib/utils";
import { isAdultBirthdate } from "@/lib/age";
import { hasCompleteProviderAddress } from "@/lib/provider-address";
import type { Profile } from "@/lib/types";
import type { GuardianApplicationAccess } from "@/lib/guardian/types";
import type { Expertise } from "@/lib/experts";
import type { LinkedAccount } from "@/app/actions/guardian";
import { changeProfileEmail } from "@/app/actions/profile-email";
import { supabaseBrowser } from "@/lib/supabaseClient";
import { StaffBadge } from "@/components/ui/StaffBadge";
import { GuardianConsentModal } from "@/components/GuardianConsentModal";
import { ExpertEntry } from "@/components/experts/ExpertEntry";
import { UserProfileModal } from "./UserProfileModal";
import { ProviderAvatarEditor } from "./ProviderAvatarEditor";
import { ProfileAvatar } from "./ProfileAvatar";
import { ProviderOpenJobs } from "./ProviderOpenJobs";
import { ProfileAddressFields } from "./ProfileAddressFields";
import { profileAgeYears, profileTags } from "./public-profile";
import { buildProfileUpdate, createProfileDraft, providerAddress, sectionChanged, type ProfileDraft, type ProfileSection } from "./profile-form";
import styles from "./ProfileEditForm.module.css";

type ProfileEditFormProps = {
    expertData?: Expertise | null;
    profile: Profile;
    className?: string;
    isStaff?: boolean;
    guardians?: LinkedAccount[];
    guardianAccess?: GuardianApplicationAccess | null;
    wards?: LinkedAccount[];
    guardianLoadError?: string | null;
    wardsLoadError?: string | null;
    pendingEmail?: string;
    emailConfirmed?: boolean;
    lastLogin?: { created_at: string } | null;
};

const dateFormatter = new Intl.DateTimeFormat("de-DE", { day: "numeric", month: "long", year: "numeric", timeZone: "Europe/Berlin" });
const signInFormatter = new Intl.DateTimeFormat("de-DE", { day: "numeric", month: "short", year: "numeric", timeZone: "Europe/Berlin", hour: "2-digit", minute: "2-digit" });
function formatDate(value: string | null | undefined, includeTime = false) {
    if (!value) return "Nicht hinterlegt";
    const date = new Date(value.length === 10 ? `${value}T12:00:00Z` : value);
    return Number.isFinite(date.getTime()) ? (includeTime ? signInFormatter : dateFormatter).format(date) : "Nicht hinterlegt";
}

type Section = ProfileSection | "email";
const titles = { public: "Öffentliches Profil", email: "E-Mail", location: "Adresse", availability: "Verfügbarkeit" };

function ProfileLinks({ profile, expertData, guardians = [], wards = [], guardianAccess, guardianLoadError: guardianError, wardsLoadError: wardsError }: ProfileEditFormProps) {
    const router = useRouter();
    const [reloading, startTransition] = useTransition();
    const [showGuardian, setShowGuardian] = useState(false);
    const isProvider = profile.account_type === "job_provider";
    const consentRequired = !isProvider && !isAdultBirthdate(profile.birthdate);
    const guardianRequired = consentRequired && !guardianError && guardianAccess?.canApply !== true;
    const pending = guardianAccess?.guardianStatus === "pending" || profile.guardian_status === "pending";
    const linked = guardians.length > 0 || wards.length > 0;
    const inviteOnly = !isProvider && !linked && !guardianError && !wardsError && (!consentRequired || guardianRequired);
    const familyStatus = guardianError || wardsError ? ""
        : guardianRequired ? pending || linked ? "Elternfreigabe ausstehend" : "Elternfreigabe einholen"
        : consentRequired ? "Elternfreigabe aktiv" : !linked ? isProvider ? "Kind einladen" : "Eltern einladen · freiwillig" : "";
    const familyRow = <>
        <span className={styles.familyIcon}><Users size={24} strokeWidth={1.65} aria-hidden="true" /></span>
        <span>
            <strong>Deine Familie</strong>
            {familyStatus && <span>{familyStatus}</span>}
            {[...guardians, ...wards].map(person => <span className={styles.relative} key={person.id}>
                {person.full_name || "Verknüpftes Konto"}
                {person.email && <span>{person.email}</span>}
                {person.linked_at && <span>Verbunden seit {formatDate(person.linked_at)}</span>}
            </span>)}
        </span>
        <ChevronRight size={19} aria-hidden="true" />
    </>;
    return <>
        <nav className={cn(styles.panel, styles.profileLinks)} aria-label="Meine Bereiche">
            {inviteOnly ? <button type="button" onClick={() => setShowGuardian(true)} className={styles.profileRow}>{familyRow}</button>
                : <Link className={styles.profileRow} href="/guardian/access" prefetch={false}>{familyRow}</Link>}
            {(guardianError || wardsError) && <div className={styles.loadError} role="alert">
                {guardianError && <p>{guardianError}</p>}{wardsError && <p>{wardsError}</p>}
                <button type="button" className={styles.button} disabled={reloading} onClick={() => startTransition(() => router.refresh())}>
                    {reloading && <Loader2 className={styles.spinner} aria-hidden="true" />}{reloading ? "Wird geladen …" : "Erneut laden"}
                </button>
            </div>}
            {expertData && <ExpertEntry data={expertData} className={styles.profileRow} />}
        </nav>
        <GuardianConsentModal isOpen={showGuardian} onClose={() => { setShowGuardian(false); router.refresh(); }}
            consentRequired={consentRequired} guardianStatus={pending ? "pending" : "none"} />
    </>;
}

function ProfileTags({ title, value }: { title: string; value: string }) {
    const tags = profileTags(value);
    if (!tags.length) return null;
    return <div className={styles.tagGroup}><h3>{title}</h3>
        <ul className={styles.tags}>{tags.map(tag => <li key={tag}>{tag}</li>)}</ul>
    </div>;
}

function Detail({ label, children }: { label: string; children: ReactNode }) {
    return <div className={styles.detail}><dt>{label}</dt><dd>{children || "Nicht hinterlegt"}</dd></div>;
}

function addressText(value: ProfileDraft) {
    return [[value.street, value.houseNumber].filter(Boolean).join(" "),
        [value.zip, value.city].filter(Boolean).join(" ")].filter(Boolean).join(", ");
}

export function ProfileEditForm(props: ProfileEditFormProps) {
    const { profile, className, isStaff = false, emailConfirmed, lastLogin, pendingEmail } = props;
    const router = useRouter();
    const params = useSearchParams();
    const focus = params.get("focus");
    const isProvider = profile.account_type === "job_provider";
    const isCompany = isProvider && profile.provider_kind === "company";
    const isVerified = isProvider && profile.provider_verification_status === "verified";
    const name = (isCompany ? profile.company_name : profile.full_name)?.trim() || "Dein Konto";
    const role = isCompany ? "Unternehmen" : isProvider ? "Privater Jobanbieter" : "Jobsuchend";
    const saved = createProfileDraft(profile);
    const providerReady = isProvider && hasCompleteProviderAddress(profile);
    const fromCreateJob = isProvider && focus === "provider-verification" && params.get("from") === "create-job";
    const openAddress = (focus === "location" && !isProvider) || (focus === "provider-verification" && isProvider && !providerReady);
    const [editing, setEditing] = useState<Section | null>(() => openAddress ? "location" : null);
    const [changes, setChanges] = useState<Partial<ProfileDraft>>({});
    const [email, setEmail] = useState("");
    const [saving, setSaving] = useState(false);
    const [refreshing, refresh] = useTransition();
    const [error, setError] = useState("");
    const [success, setSuccess] = useState<{ section: Section; message: string } | null>(null);
    const [showPreview, setShowPreview] = useState(false);
    const busy = saving || refreshing;
    const locked = useRef(false);
    const returnTo = useRef<Section | null>(null);
    const draft = { ...saved, ...changes };
    const publicDraft = editing === "public";
    const address = isProvider ? providerAddress(draft) : null;
    const validAddress = isProvider ? !!address
        : !!draft.city.trim() && (!draft.street.trim() || (draft.lat !== null && draft.lng !== null));
    let dirty = false;
    if (editing === "email") {
        dirty = !!email.trim() && email.trim().toLowerCase() !== profile.email?.toLowerCase();
    } else if (editing === "location" && isProvider) {
        dirty = Object.hasOwn(changes, "street") && (!providerReady || sectionChanged("location", draft, saved, isProvider));
    } else if (editing) {
        dirty = sectionChanged(editing, draft, saved, isProvider);
    }
    const canSave = dirty && (editing !== "location" || validAddress);
    const city = editing === "location" && validAddress ? draft.city : saved.city;
    const addressDraft = editing === "location" && canSave;
    const previewDraft = (publicDraft && dirty) || city !== saved.city || (addressDraft && isVerified);
    const [handledFocus, setHandledFocus] = useState(focus);
    if (handledFocus !== focus) {
        setHandledFocus(focus);
        if (!editing && openAddress) setEditing("location");
    }

    useEffect(() => {
        if (focus !== "location" && !(focus === "provider-verification" && isProvider)) return;
        const frame = requestAnimationFrame(() => {
            const row = document.getElementById("location-section");
            row?.scrollIntoView({ block: "center" });
            if (isProvider) document.getElementById("edit-location")?.focus({ preventScroll: true });
        });
        return () => cancelAnimationFrame(frame);
    }, [focus, isProvider]);

    useEffect(() => {
        if (editing) {
            const form = document.getElementById("profile-editor");
            const input = form?.querySelector<HTMLElement>("textarea, input:not([type=hidden]):not(:disabled)");
            (input || form)?.focus({ preventScroll: true });
            form?.scrollIntoView({ block: "nearest" });
        } else if (returnTo.current) {
            document.getElementById(`edit-${returnTo.current}`)?.focus({ preventScroll: true });
            returnTo.current = null;
        }
    }, [editing]);

    useEffect(() => {
        if (!dirty) return;
        const warn = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = true; };
        window.addEventListener("beforeunload", warn);
        return () => window.removeEventListener("beforeunload", warn);
    }, [dirty]);

    function update(values: Partial<ProfileDraft>) {
        setError("");
        setChanges(current => ({ ...current, ...values }));
    }
    function closeEditor() {
        returnTo.current = editing;
        setEditing(null);
        setError("");
        setChanges({});
        setEmail("");
    }
    async function save(event: FormEvent) {
        event.preventDefault();
        if (busy || locked.current || !editing || !canSave) return;
        locked.current = true;
        setSaving(true);
        setError("");
        try {
            let message = "Gespeichert";
            if (editing === "email") {
                const result = await changeProfileEmail(profile.id, email.trim());
                if (result.error) { setError(result.error); return; }
                if (result.status === "pending") message = "Bitte bestätige die Änderung über die E-Mails von JobBridge.";
                if (result.status === "unchanged") message = "Diese Adresse ist bereits hinterlegt.";
            } else if (editing === "location" && isProvider) {
                const { data: { user }, error: authError } = await supabaseBrowser.auth.getUser();
                if (authError || user?.id !== profile.id || !address) { setError("Bitte lade dein Profil neu."); return; }
                const { data, error } = await supabaseBrowser.rpc("request_provider_verification", address);
                if (error || !data || typeof data !== "object" || !("ok" in data) || data.ok !== true) {
                    setError("Die Adresse konnte nicht gespeichert werden. Prüfe deine Auswahl und versuche es erneut.");
                    return;
                }
            } else {
                const payload = buildProfileUpdate(draft, isProvider, editing);
                const { data, error } = await supabaseBrowser.from("profiles").update(payload).eq("id", profile.id).select("id").single();
                if (error || data?.id !== profile.id) throw new Error();
            }
            refresh(() => {
                setSuccess({ section: editing, message });
                closeEditor();
                router.refresh();
            });
        } catch {
            setError("Speichern ist gerade nicht möglich. Deine Eingaben bleiben erhalten. Bitte versuche es erneut.");
        } finally {
            locked.current = false;
            setSaving(false);
        }
    }

    function editButton(section: Section) {
        const label = titles[section] + " bearbeiten";
        if (editing === section) return null;
        return <button id={`edit-${section}`} title={label} aria-label={label} className={styles.edit}
            type="button" disabled={busy || dirty} onClick={() => {
                setChanges({}); setEmail(""); setSuccess(null); setError(""); setEditing(section);
            }}>
            <Pencil size={16} aria-hidden="true" />
            {section === "public" && <span>Bearbeiten</span>}
        </button>;
    }
    function editor(section: Section, fields: ReactNode) {
        if (editing !== section) return success?.section === section
            ? <p role="status" className={styles.success}><Check size={15} aria-hidden="true" />{success.message}</p> : null;
        return <form id="profile-editor" tabIndex={-1} aria-label={titles[section] + " bearbeiten"}
            onSubmit={save} className={styles.form} onKeyDown={event => {
                if (event.key !== "Escape" || busy || event.nativeEvent.isComposing || event.defaultPrevented || showPreview) return;
                if ((event.target as Element).getAttribute("aria-expanded") !== "true") closeEditor();
            }}>
            <fieldset disabled={busy} className={styles.fields}>{fields}</fieldset>
            {error && <p className={styles.error} role="alert">{error}</p>}
            <div className={styles.actions}>
                <button type="button" disabled={busy} className={styles.textButton} onClick={closeEditor}>Abbrechen</button>
                <button type="submit" disabled={busy || !canSave} className={cn(styles.button, styles.primary)}>
                    {busy && <Loader2 className={styles.spinner} size={16} aria-hidden="true" />}
                    {section === "email" ? "Bestätigung anfordern" : "Speichern"}
                </button>
            </div>
        </form>;
    }

    return <div className={cn(styles.page, className)}>
        <header className={styles.header}>
            <h1>{isCompany ? "Firmenprofil" : "Dein Profil"}</h1>
            <button type="button" className={cn(styles.button, styles.preview)} onClick={() => setShowPreview(true)}
                aria-label="Öffentliche Vorschau" aria-haspopup="dialog">
                <Eye size={18} aria-hidden="true" /><span><span className={styles.prefix}>Öffentliche </span>Vorschau</span>
            </button>
        </header>
        <div className={styles.layout}>
            <section className={cn(styles.panel, styles.public)} aria-labelledby="public-profile-heading">
                <div className={styles.identity}>
                    <div className={styles.portrait}>
                        <ProfileAvatar url={profile.avatar_url ?? null} name={name} className={styles.avatar} expandable />
                    </div>
                    <ProviderAvatarEditor owner={profile.id} url={profile.avatar_url ?? null} onSave={() => router.refresh()} />
                    <div className={styles.identityCopy}>
                        <h2 id="public-profile-heading">{name}</h2>
                        <p>{[role, saved.city].filter(Boolean).join(" · ")}</p>
                        {isStaff && <StaffBadge className={styles.staff} />}
                        {isVerified && <p className={styles.trust}><ShieldCheck size={15} aria-hidden="true" />Adresse geprüft</p>}
                    </div>
                </div>
                <div className={styles.about}>
                    <div className={styles.heading}>
                        <h3>{isCompany ? "Über das Unternehmen" : "Über mich"}</h3>
                        {editButton("public")}
                    </div>
                    {!publicDraft && <>
                        {saved.bio && <p className={styles.bio}>{saved.bio}</p>}
                        {!saved.bio && (isProvider || (!profileTags(saved.skills).length && !profileTags(saved.interests).length)) &&
                            <p className={styles.placeholder}>{isCompany ? "Stelle dein Unternehmen kurz vor." : "Stell dich kurz vor."}</p>}
                        {!isProvider && <>
                            <ProfileTags title="Fähigkeiten" value={saved.skills} />
                            <ProfileTags title="Interessen" value={saved.interests} />
                        </>}
                    </>}
                    {editor("public", <>
                        <textarea aria-label={isCompany ? "Über das Unternehmen" : "Über mich"} rows={3}
                            id="bio" className={styles.input} value={draft.bio} onChange={event => update({ bio: event.target.value })}
                            placeholder={isProvider ? "Welche Unterstützung suchst du?" : "Wobei kannst du helfen?"} />
                        {!isProvider && <>
                            <div className={styles.field}><label htmlFor="skills">Fähigkeiten</label>
                                <input id="skills" className={styles.input} value={draft.skills} aria-describedby="tag-hint"
                                    onChange={event => update({ skills: event.target.value })} placeholder="Mathe, Gartenarbeit" /></div>
                            <div className={styles.field}><label htmlFor="interests">Interessen</label>
                                <input id="interests" className={styles.input} value={draft.interests} aria-describedby="tag-hint"
                                    onChange={event => update({ interests: event.target.value })} placeholder="Musik, Sport" />
                                <p id="tag-hint" className={styles.hint}>Trenne mehrere Begriffe mit Kommas.</p></div>
                        </>}
                        <p className={styles.hint}>Für andere sichtbar. Lass private Kontaktdaten hier weg.</p>
                    </>)}
                </div>
            </section>

            <div className={styles.account} aria-label="Dein Konto" role="group">
                <section className={cn(styles.panel, styles.personal)} aria-labelledby="private-profile-heading">
                    <div className={styles.heading}>
                        <h2 id="private-profile-heading">Persönliche Daten</h2>
                        <span className={styles.visibility}><LockKeyhole size={14} aria-hidden="true" />Privat</span>
                    </div>
                    <dl className={styles.details}>
                        <div className={styles.detail}>
                            <dt>E-Mail</dt>
                            <dd>
                                <span className={styles.email}>{profile.email || "Nicht hinterlegt"}
                                    {emailConfirmed && profile.email && <span title="E-Mail bestätigt">
                                        <Check size={16} aria-hidden="true" /><span className={styles.srOnly}>E-Mail bestätigt</span>
                                    </span>}
                                </span>
                                {!emailConfirmed && <p className={styles.hint}>E-Mail-Bestätigung ausstehend</p>}
                                {pendingEmail && pendingEmail !== profile.email &&
                                    <p className={styles.hint}>Bestätigung für {pendingEmail} ausstehend</p>}
                                {editor("email", <div className={styles.field}>
                                    <label htmlFor="email">Neue E-Mail-Adresse</label>
                                    <input type="email" required autoComplete="email" id="email" maxLength={254} className={styles.input}
                                        value={email} onChange={event => { setError(""); setEmail(event.target.value); }} />
                                    <p className={styles.hint}>Bis zur Bestätigung gilt deine bisherige Adresse.</p>
                                </div>)}
                                {editButton("email")}
                            </dd>
                        </div>
                        <div className={styles.detail} id="location-section">
                            <dt>{isCompany ? "Firmenadresse" : "Wohnadresse"}</dt>
                            <dd>
                                {addressText(saved) || "Nicht hinterlegt"}
                                {saved.street && profile.country && profile.country !== "DE" && <span> · {profile.country}</span>}
                                {isProvider && !providerReady && <p className={styles.hint}>
                                    {profile.provider_verification_status === "rejected" ? "Bitte prüfe deine Adresse und reiche sie erneut ein."
                                        : "Für dein erstes Angebot brauchst du eine vollständige Adresse."}</p>}
                                {editor("location", <ProfileAddressFields saved={saved} draft={draft} provider={isProvider}
                                    verified={isVerified} onChange={update} />)}
                                {editButton("location")}
                                {fromCreateJob && editing !== "location" && providerReady &&
                                    <Link className={styles.returnLink} href="/app-home/offers/new">Weiter zum Jobangebot</Link>}
                            </dd>
                        </div>
                        <div className={styles.detail}>
                            <dt><label htmlFor={editing === "availability" ? "availabilityNote" : undefined}>Verfügbarkeit</label></dt>
                            <dd>
                                {editing !== "availability" && (saved.availabilityNote || "Nicht hinterlegt")}
                                {editor("availability", <input id="availabilityNote" className={styles.input} value={draft.availabilityNote}
                                    onChange={event => update({ availabilityNote: event.target.value })} placeholder="Zum Beispiel samstags ab 10 Uhr" />)}
                                {editButton("availability")}
                            </dd>
                        </div>
                        <Detail label="Geburtsdatum">{formatDate(profile.birthdate)}</Detail>
                        {isCompany && <Detail label="Kontakt-E-Mail des Unternehmens">{profile.company_contact_email}</Detail>}
                        {isCompany && profile.company_message && <Detail label="Nachricht aus der Registrierung">{profile.company_message}</Detail>}
                    </dl>
                </section>

                <section className={cn(styles.panel, styles.accountInfo)} aria-labelledby="account-heading">
                    <h2 id="account-heading">Konto</h2>
                    <dl className={styles.facts}>
                        <Detail label={isCompany ? "Ansprechperson" : "Vollständiger Name"}>{profile.full_name}</Detail>
                        <Detail label="Land">{profile.country === "DE" ? "Deutschland" : profile.country}</Detail>
                        <Detail label="Mitglied seit">{formatDate(profile.created_at)}</Detail>
                        {lastLogin && <Detail label="Letzte Anmeldung">{formatDate(lastLogin.created_at, true)}</Detail>}
                    </dl>
                </section>
            </div>
            <div className={styles.related}>
                <ProfileLinks {...props} />
                {isProvider && <div className={styles.panel}><ProviderOpenJobs providerId={profile.id} /></div>}
            </div>
        </div>
        <UserProfileModal isOpen={showPreview} onClose={() => setShowPreview(false)} isStaff={isStaff}
            preview isDraft={previewDraft} profile={{
                id: profile.id, full_name: profile.full_name, company_name: isCompany ? profile.company_name : null,
                account_type: profile.account_type, avatar_url: profile.avatar_url, city, country: profile.country,
                created_at: profile.created_at, provider_verification_status: addressDraft ? null : profile.provider_verification_status,
                age_years: isProvider ? null : profileAgeYears({ id: profile.id, birthdate: profile.birthdate }),
                bio: draft.bio, interests: isProvider ? null : draft.interests, skills: isProvider ? null : draft.skills,
            }} />
    </div>;
}
