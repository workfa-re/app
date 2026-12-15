"use client";

import { useEffect, useMemo, useRef, useState, useTransition, type FormEvent } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { Check, ChevronRight, Clock, Eye, Loader2, LockKeyhole, MapPin, Pencil, ShieldCheck, Users, X } from "lucide-react";
import type { Profile } from "@/lib/types";
import type { GuardianApplicationAccess } from "@/lib/guardian/types";
import { cn } from "@/lib/utils";
import { isAdultBirthdate } from "@/lib/age";
import Link from "next/link";
import { supabaseBrowser } from "@/lib/supabaseClient";
import { LocationAutocomplete, type LocationDetails } from "@/components/ui/LocationAutocomplete";
import { UserProfileModal } from "./UserProfileModal";
import { ProviderAvatarEditor } from "./ProviderAvatarEditor";
import { ProfileAvatar } from "./ProfileAvatar";
import { ProviderOpenJobs } from "./ProviderOpenJobs";
import { profileAgeYears } from "./public-profile";
import { StaffBadge } from "@/components/ui/StaffBadge";
import { ProviderVerificationModal } from "./ProviderVerificationModal";
import { GuardianConsentModal } from "@/components/GuardianConsentModal";
import type { LinkedAccount } from "@/app/actions/guardian";
import { buildProfileUpdate, createProfileDraft, type ProfileDraft } from "./profile-form";
import { ExpertEntry } from "@/components/experts/ExpertEntry";
import type { Expertise } from "@/lib/experts";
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
    emailConfirmed?: boolean;
    lastLogin?: { created_at: string } | null;
};

const dateFormatter = new Intl.DateTimeFormat("de-DE", { day: "numeric", month: "long", year: "numeric" });
const signInFormatter = new Intl.DateTimeFormat("de-DE", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });
function formatDate(value: string | null | undefined, includeTime = false) {
    if (!value) return "Nicht hinterlegt";
    const date = new Date(value.length === 10 ? `${value}T12:00:00` : value);
    return Number.isFinite(date.getTime()) ? (includeTime ? signInFormatter : dateFormatter).format(date) : "Nicht hinterlegt";
}
function tags(value: string) {
    return [...new Set(value.split(",").map(part => part.trim()).filter(Boolean))];
}

export function ProfileEditForm({ profile, expertData, className, isStaff = false, guardians = [], guardianAccess = null, wards = [], guardianLoadError: guardianError = null, wardsLoadError: wardsError = null, emailConfirmed = false, lastLogin = null }: ProfileEditFormProps) {
    const router = useRouter();
    const searchParams = useSearchParams();
    const [avatarURL, setAvatarURL] = useState(profile.avatar_url ?? null);
    const isProvider = profile.account_type === "job_provider";
    const isCompany = isProvider && profile.provider_kind === "company";
    const isVerified = profile.provider_verification_status === "verified";
    const hasProviderAddress = Boolean(profile.street?.trim() && profile.house_number?.trim() && profile.city?.trim() && profile.zip?.trim() && profile.lat != null && profile.lng != null);
    const name = (isCompany ? profile.company_name : profile.full_name)?.trim() || "Dein Konto";
    const role = isCompany ? "Unternehmen" : isProvider ? "Privater Jobanbieter" : "Jobsuchend";
    const focusTarget = searchParams.get("focus");
    const [editing, setEditing] = useState(() => focusTarget === "location" && !isProvider);
    const [draft, setDraft] = useState(() => createProfileDraft(profile));
    const [savedDraft, setSavedDraft] = useState(() => createProfileDraft(profile));
    const [saving, setSaving] = useState(false);
    const [handledFocus, setHandledFocus] = useState(focusTarget);
    if (handledFocus !== focusTarget) {
        setHandledFocus(focusTarget);
        if (focusTarget === "location" && !isProvider) setEditing(true);
    }
    const savingRef = useRef(false);
    const editButtonRef = useRef<HTMLButtonElement>(null);
    const bioRef = useRef<HTMLTextAreaElement>(null);
    const [saveState, setSaveState] = useState<{ type: "ok" | "error"; message: string } | null>(null);
    const [showPreview, setShowPreview] = useState(false);
    const [showVerification, setShowVerification] = useState(false);
    const [showGuardian, setShowGuardian] = useState(false);
    const [reloading, startTransition] = useTransition();
    const consentRequired = !isProvider && !isAdultBirthdate(profile.birthdate);
    const guardianRequired = consentRequired && !guardianError && guardianAccess?.canApply !== true;
    const pending = guardianAccess?.guardianStatus === "pending" || profile.guardian_status === "pending";
    const linked = guardians.length > 0 || wards.length > 0;
    const inviteOnly = !isProvider && !linked && !guardianError && !wardsError && (!consentRequired || guardianRequired);
    const familyNames = [...guardians, ...wards].map(person => person.full_name).filter(Boolean).join(" · ");
    const familyStatus = guardianError || wardsError ? ""
        : guardianRequired ? pending || linked ? "Elternfreigabe ausstehend" : "Elternfreigabe einholen"
        : consentRequired ? "Elternfreigabe aktiv" : !linked ? isProvider ? "Kind einladen" : "Eltern einladen · freiwillig" : "";
    const familyLabel = [familyNames, familyStatus].filter(Boolean).join(" · ");
    const familyRow = <>
        <span className={styles.familyIcon}><Users size={24} strokeWidth={1.65} aria-hidden="true" /></span>
        <span><strong>Deine Familie</strong>{familyLabel && <span>{familyLabel}</span>}</span>
        <ChevronRight size={19} aria-hidden="true" />
    </>;
    const showPrivate = editing || (isProvider && (focusTarget === "provider-verification" || focusTarget === "location"));
    const hasBio = !!draft.bio.trim() || (!isProvider && (tags(draft.skills).length > 0 || tags(draft.interests).length > 0));
    const payload = useMemo(() => buildProfileUpdate(draft, isProvider), [draft, isProvider]);
    const isDirty = JSON.stringify(payload) !== JSON.stringify(buildProfileUpdate(savedDraft, isProvider));
    const visibleCity = isProvider ? profile.city : draft.city;
    const street = isProvider ? profile.street : draft.street;
    const houseNumber = isProvider ? profile.house_number : draft.houseNumber;
    const location = [isProvider ? profile.zip : draft.zip, visibleCity].filter(Boolean).join(" ");

    useEffect(() => {
        const id = focusTarget === "location" ? "location-section"
            : focusTarget === "provider-verification" && isProvider && !isVerified ? "provider-verification-section" : null;
        if (!id) return;
        const frame = requestAnimationFrame(() => {
            const section = document.getElementById(id);
            section?.scrollIntoView({ behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth", block: "start" });
            section?.focus({ preventScroll: true });
        });
        return () => cancelAnimationFrame(frame);
    }, [focusTarget, isProvider, isVerified]);

    function change<K extends keyof ProfileDraft>(key: K, value: ProfileDraft[K]) {
        setDraft(current => ({ ...current, [key]: value }));
        setSaveState(null);
    }
    function selectLocation(selected: LocationDetails) {
        setDraft(current => ({ ...current, street: selected.address_line1, houseNumber: selected.house_number ?? "", city: selected.city || current.city, zip: selected.postcode || selected.postal_code || current.zip, lat: selected.lat ?? null, lng: selected.lon ?? selected.lng ?? null }));
        setSaveState(null);
    }
    function finishEditing() {
        setEditing(false);
        requestAnimationFrame(() => editButtonRef.current?.focus());
    }
    function cancel() {
        if (savingRef.current) return;
        setDraft(savedDraft);
        setSaveState(null);
        finishEditing();
    }
    async function save(event: FormEvent) {
        event.preventDefault();
        if (savingRef.current || !isDirty) return;
        savingRef.current = true;
        setSaving(true);
        setSaveState(null);
        const submittedDraft = { ...draft };
        try {
            const { data, error } = await supabaseBrowser.from("profiles").update(payload).eq("id", profile.id).select("id").single();
            if (error) throw error;
            if (data?.id !== profile.id) throw new Error("Dein Profil konnte nicht gespeichert werden. Bitte versuche es erneut.");
            setSavedDraft(submittedDraft);
            setSaveState({ type: "ok", message: "Deine Änderungen sind gespeichert." });
            finishEditing();
            router.refresh();
        } catch (error) {
            setSaveState({ type: "error", message: error instanceof Error ? error.message : "Speichern gerade nicht möglich. Bitte versuche es erneut." });
        } finally {
            savingRef.current = false;
            setSaving(false);
        }
    }
    return <section className={cn(styles.page, !editing && styles.overview, className)}>
        <header className={styles.header}>
            <h1>{isCompany ? "Firmenprofil" : "Dein Profil"}</h1>
            {!editing && <button ref={editButtonRef} type="button" className={styles.button} onClick={() => { setEditing(true); setSaveState(null); requestAnimationFrame(() => bioRef.current?.focus({ preventScroll: true })); }}><Pencil aria-hidden="true" />Bearbeiten</button>}
            {editing && <span className={styles.editLabel}>Profil bearbeiten</span>}
        </header>
        <div className={styles.layout}>
            <aside className={cn(styles.panel, styles.identity)} aria-label="Dein Konto">
                <div className={styles.identityMain}>
                    <ProfileAvatar url={avatarURL} name={name} className={styles.avatar} expandable />
                    <div className={styles.identityCopy}>
                        <h2 className={styles.name}>{name}</h2>
                        <div className={styles.identitySubline}>
                            <p className={styles.role}>{role}</p>
                            {isStaff && <StaffBadge className={styles.staffBadge} />}
                        </div>
                        <div className={styles.identityFacts}>
                            {visibleCity && <p className={styles.identityMeta}><MapPin aria-hidden="true" /><span>{visibleCity}</span></p>}
                            {isProvider && isVerified && <p className={styles.identityTrust}><ShieldCheck aria-hidden="true" /><span>Adresse geprüft</span></p>}
                        </div>
                    </div>
                </div>
                {editing && (isProvider || profile.account_type === "job_seeker") && <ProviderAvatarEditor owner={profile.id} url={avatarURL} onSave={value => { setAvatarURL(value); router.refresh(); }} />}
                <button type="button" className={cn(styles.button, styles.preview)} onClick={() => setShowPreview(true)}><Eye aria-hidden="true" />Öffentliche Vorschau</button>
            </aside>
            <form className={styles.form} onSubmit={save} aria-label="Dein Profil bearbeiten">
                <fieldset disabled={saving} className={styles.fields}>
                    {!editing && <nav className={cn(styles.panel, styles.profileLinks)} aria-label="Meine Bereiche">
                        {inviteOnly ? <button type="button" onClick={() => setShowGuardian(true)} className={styles.profileRow}>{familyRow}</button>
                            : <Link className={styles.profileRow} href="/guardian/access" prefetch={false}>{familyRow}</Link>}
                        {(guardianError || wardsError) && <div className={styles.loadError} role="alert">
                            {guardianError && <p>{guardianError}</p>}{wardsError && <p>{wardsError}</p>}
                            <button type="button" className={styles.button} disabled={reloading} onClick={() => startTransition(() => router.refresh())}>
                                {reloading && <Loader2 className={styles.spinner} aria-hidden="true" />}{reloading ? "Wird geladen …" : "Erneut laden"}
                            </button>
                        </div>}
                        {expertData && <ExpertEntry data={expertData} className={styles.profileRow} />}
                        {isProvider && !showPrivate && <button type="button" className={styles.profileRow} onClick={() => setShowVerification(true)}>
                            <span className={styles.familyIcon}><MapPin size={22} aria-hidden="true" /></span>
                            <span><strong>Wohnadresse</strong><span>{hasProviderAddress ? "Adresse ändern" : "Adresse angeben"}</span></span>
                            <ChevronRight size={19} aria-hidden="true" />
                        </button>}
                    </nav>}
                    {(editing || hasBio) && <section className={styles.panel} aria-labelledby="public-profile-heading">
                        <div className={styles.sectionHeading}><h2 id="public-profile-heading">Öffentliches Profil</h2><span className={styles.visibility}><Eye aria-hidden="true" />Für andere sichtbar</span></div>
                        {editing ? <div className={styles.formGrid}>
                            <div className={styles.field}><label htmlFor="bio">{isCompany ? "Über das Unternehmen" : "Über mich"}</label><textarea ref={bioRef} id="bio" rows={4} className={styles.input} value={draft.bio} onChange={event => change("bio", event.target.value)} placeholder={isProvider ? "Wer du bist und welche Unterstützung du suchst." : "Was du gerne machst und wobei du helfen kannst."} /></div>
                            {!isProvider && <div className={styles.twoColumns}>
                                <div className={styles.field}><label htmlFor="skills">Fähigkeiten</label><input id="skills" className={styles.input} value={draft.skills} onChange={event => change("skills", event.target.value)} placeholder="Zum Beispiel Mathe, Gartenarbeit" /><span className={styles.fieldHint}>Mit Komma trennen</span></div>
                                <div className={styles.field}><label htmlFor="interests">Interessen</label><input id="interests" className={styles.input} value={draft.interests} onChange={event => change("interests", event.target.value)} placeholder="Zum Beispiel Sport, Technik" /><span className={styles.fieldHint}>Mit Komma trennen</span></div>
                            </div>}
                        </div> : <div className={styles.publicSummary}>
                            {draft.bio.trim() && <p className={styles.bio}>{draft.bio.trim()}</p>}
                            {!isProvider && <div className={styles.tagGroups}>
                                <ProfileTags title="Fähigkeiten" values={tags(draft.skills)} />
                                <ProfileTags title="Interessen" values={tags(draft.interests)} />
                            </div>}
                        </div>}
                    </section>}
                    {!editing && isProvider && <ProviderOpenJobs providerId={profile.id} />}
                    {showPrivate && <section className={styles.panel} aria-labelledby="private-profile-heading">
                        <div className={styles.sectionHeading}><h2 id="private-profile-heading">Private Angaben</h2><span className={styles.visibility}><LockKeyhole aria-hidden="true" />Nur für dich sichtbar</span></div>
                        {isProvider && <div id="provider-verification-section" tabIndex={-1} className={styles.notice}>
                            <MapPin aria-hidden="true" />
                            <div className={styles.noticeCopy}><strong>{hasProviderAddress ? "Deine Adresse ist hinterlegt" : "Deine Wohnadresse"}</strong><p>{hasProviderAddress ? "Sie bleibt privat. Du kannst deinen Job jetzt erstellen." : "Hinterlege deine Adresse, bevor du deinen ersten Job veröffentlichst."}</p></div>
                            <button type="button" className={styles.button} onClick={() => setShowVerification(true)}>{hasProviderAddress ? "Adresse ändern" : "Adresse angeben"}</button>
                        </div>}
                        <div className={styles.privateGrid}>
                            <div id="location-section" className={styles.privateGroup} tabIndex={-1}>
                                <h3><MapPin aria-hidden="true" />Wohnort</h3>
                                {editing && !isProvider ? <div className={styles.formGrid}>
                                    <div className={styles.field}><label htmlFor="profile-location-search">Adresse suchen</label><div className={styles.search}><LocationAutocomplete inputId="profile-location-search" onSelect={selectLocation} placeholder="Straße und Ort suchen" /></div></div>
                                    <div className={styles.street}>
                                        <div className={styles.field}><label htmlFor="street">Straße</label><input id="street" name="street" autoComplete="address-line1" className={styles.input} value={draft.street} onChange={event => { setDraft(current => ({ ...current, street: event.target.value, lat: null, lng: null })); setSaveState(null); }} /></div>
                                        <div className={styles.field}><label htmlFor="houseNumber">Nr.</label><input id="houseNumber" name="houseNumber" autoComplete="address-line2" className={styles.input} value={draft.houseNumber} onChange={event => { setDraft(current => ({ ...current, houseNumber: event.target.value, lat: null, lng: null })); setSaveState(null); }} /></div>
                                    </div>
                                    <p className={styles.fieldHint}>{location || "Noch kein Ort hinterlegt"}{draft.street && draft.lat === null && ". Wähle einen Suchvorschlag, um Entfernungen zu berechnen."}</p>
                                </div> : <><p className={styles.address}>{[street, houseNumber].filter(Boolean).join(" ") || "Keine Straße hinterlegt"}<br />{location || "Kein Ort hinterlegt"}</p>
                                    {isProvider && <p className={styles.detailNote}>{hasProviderAddress ? "Adresse hinterlegt" : "Noch keine vollständige Adresse hinterlegt"}</p>}</>}
                                <div className={styles.availability}>
                                    {editing ? <div className={styles.field}><label htmlFor="availabilityNote">Verfügbarkeit</label><input id="availabilityNote" className={styles.input} value={draft.availabilityNote} onChange={event => change("availabilityNote", event.target.value)} placeholder="Zum Beispiel nachmittags und am Wochenende" /></div> : <><h3><Clock aria-hidden="true" />Verfügbarkeit</h3><p className={draft.availabilityNote.trim() ? styles.value : styles.empty}>{draft.availabilityNote.trim() || "Noch nicht hinterlegt"}</p></>}
                                </div>
                            </div>
                            <div className={styles.privateGroup}><h3><LockKeyhole aria-hidden="true" />Kontakt</h3><dl className={styles.contactList}>
                                <div><dt>{isCompany ? "Ansprechperson" : "Vollständiger Name"}</dt><dd>{profile.full_name || "Nicht hinterlegt"}</dd></div>
                                <div><dt>E-Mail</dt><dd>{profile.email || "Nicht hinterlegt"}</dd></div>
                                <div><dt className={styles.srOnly}>E-Mail-Bestätigung</dt><dd className={styles.detailNote}>{emailConfirmed ? <><Check aria-hidden="true" />E-Mail bestätigt</> : <><Clock aria-hidden="true" />E-Mail-Bestätigung ausstehend</>}</dd></div>
                                {isCompany && <div><dt>Kontakt-E-Mail des Unternehmens</dt><dd>{profile.company_contact_email || "Nicht hinterlegt"}</dd></div>}
                                {editing && [...guardians, ...wards].map(person => <div key={person.id}>
                                    <dt>{person.full_name || "Verknüpftes Konto"}</dt>
                                    <dd>{person.email}</dd>
                                    {person.linked_at && <dd className={styles.detailNote}>Verbunden seit {formatDate(person.linked_at)}</dd>}
                                </div>)}
                            </dl></div>
                        </div>
                        <dl className={styles.dataList} aria-label="Kontodaten">
                            <div><dt>Geburtsdatum</dt><dd>{formatDate(profile.birthdate)}</dd></div>
                            <div><dt>Land</dt><dd>{profile.country === "DE" ? "Deutschland" : profile.country || "Nicht hinterlegt"}</dd></div>
                            <div><dt>Mitglied seit</dt><dd>{formatDate(profile.created_at)}</dd></div>
                            {lastLogin && <div><dt>Letzte Anmeldung</dt><dd>{formatDate(lastLogin.created_at, true)}</dd></div>}
                            {isCompany && <div><dt>Unternehmen</dt><dd>{profile.company_name || "Nicht hinterlegt"}</dd></div>}
                            {isCompany && profile.company_message && <div className={styles.wide}><dt>Nachricht aus der Registrierung</dt><dd>{profile.company_message}</dd></div>}
                        </dl>
                    </section>}
                </fieldset>
                {editing && <div className={styles.saveBar}>
                    <span className={styles.feedback} role={saveState?.type === "error" ? "alert" : "status"} data-state={saveState?.type}>{saveState?.message || (saving ? "Änderungen werden gespeichert …" : isDirty ? "Ungespeicherte Änderungen" : "Noch keine Änderungen")}</span>
                    <div className={styles.saveActions}><button type="button" disabled={saving} className={styles.button} onClick={cancel}><X aria-hidden="true" />Abbrechen</button><button type="submit" disabled={saving || !isDirty} className={cn(styles.button, styles.primary)}>{saving ? <Loader2 className={styles.spinner} aria-hidden="true" /> : <Check aria-hidden="true" />}{saving ? "Wird gespeichert …" : "Speichern"}</button></div>
                </div>}
                {!editing && saveState && <p className={styles.feedback} role="status">{saveState.message}</p>}
            </form>
        </div>
        <UserProfileModal isOpen={showPreview} onClose={() => setShowPreview(false)} isStaff={isStaff} isDraft={isDirty} profile={{
            id: profile.id, full_name: profile.full_name, company_name: isCompany ? profile.company_name : null,
            account_type: profile.account_type, avatar_url: avatarURL, city: visibleCity, country: profile.country,
            created_at: profile.created_at, provider_verification_status: profile.provider_verification_status,
            age_years: isProvider ? null : profileAgeYears({ id: profile.id, birthdate: profile.birthdate }),
            bio: draft.bio, interests: isProvider ? null : draft.interests, skills: isProvider ? null : draft.skills,
        }} />
        <GuardianConsentModal isOpen={showGuardian} onClose={() => { setShowGuardian(false); router.refresh(); }} consentRequired={consentRequired} guardianStatus={pending ? "pending" : "none"} />
        <ProviderVerificationModal isOpen={showVerification} onClose={() => setShowVerification(false)} onSubmitted={() => { setShowVerification(false); router.refresh(); }} />
    </section>;
}

function ProfileTags({ title, values }: { title: string; values: string[] }) {
    if (!values.length) return null;
    return <div><h3>{title}</h3><ul className={styles.tags}>{values.map(value => <li key={value}>{value}</li>)}</ul></div>;
}
