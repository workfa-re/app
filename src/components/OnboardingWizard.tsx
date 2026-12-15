"use client";

import { ageInBerlin } from "@/lib/age";
import { appOriginForHost } from "@/lib/app-origin";
import { useState, useEffect, useCallback, useRef, useSyncExternalStore, type ReactNode } from "react";
import { OnboardingFrame, OnboardingHeading as CardHeader, OnboardingChoice as ChoiceTile } from "./onboarding/OnboardingFrame";
import { ButtonPrimary } from "./ui/ButtonPrimary";
import { ButtonSecondary } from "./ui/ButtonSecondary";
import { signUpWithEmail, signInWithEmail } from "@/lib/authClient";
import { supabaseBrowser } from "@/lib/supabaseClient";
import { useEmailResend } from "@/lib/hooks/useEmailResend";
import { type OnboardingRole, type Profile } from "@/lib/types";
import { safeInternalRedirectOr } from "@/lib/safe-redirect";
import { readBrandStorage, writeBrandStorage, removeBrandStorage } from "@/lib/brand-storage";
import { ArrowRight, BriefcaseBusiness, HandHeart, Building2, Eye, EyeOff, Loader2, Pencil, ShieldCheck } from "lucide-react";
import { LocationStep } from "./onboarding/LocationStep";
import { ProviderAddressStep } from "./onboarding/ProviderAddressStep";
import { CinematicDateInput } from "@/components/ui/CinematicDateInput";
import { getOnboardingCompanyError, getOnboardingProfileError, getProviderOnboardingAddressError, type ProviderOnboardingAddress } from "@/lib/onboarding-validation";
import type { User } from "@supabase/supabase-js";
import { useRouter } from "next/navigation";
import { guardianReturnPath, guardianSignupHref } from "@/lib/guardian/navigation";
import {
  getInitialOnboardingRole,
  onboardingProgress,
  getOnboardingProfileNextStep,
  onboardingNeedsProviderAddress,
  getOnboardingEntryStep,
  inferOnboardingRole,
  mustChooseOnboardingRole,
  type OnboardingStep,
} from "@/lib/onboardingFlow";

type Step = OnboardingStep;

type AuthMode = "signup" | "signin" | null;

type OnboardingDraft = {
  version: 1;
  step: Step;
  mode: AuthMode;
  email: string;
  profileData: {
    role: OnboardingRole | null;
    fullName: string;
    birthdate: string;
    region: string;
    marketId: string | null;
    companyName: string;
    companyEmail: string;
    companyMessage: string;
  };
  updatedAt: number;
};

type OnboardingWizardProps = {
  initialProfile?: Profile | null;
  forcedStep?: Step | null;
  initialEmail?: string;
  initialRegion?: string;
  redirectTo?: string;
  initialMode?: AuthMode;
  isJustVerified?: boolean;
  reserveFooterSpace?: boolean;
  initialError?: string | null;
  providerUpgrade?: boolean;
  familySetup?: boolean;
};

const getErrorMessage = (err: unknown, fallback: string) =>
  err instanceof Error ? err.message : fallback;

const normalizeEmail = (value: string | null | undefined) => value?.trim().toLowerCase() || "";
const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

const ONBOARDING_DRAFT_KEY = "workfare-onboarding-draft:v1";
const DRAFT_MAX_AGE_MS = 1000 * 60 * 60 * 24 * 14;

const isProfileComplete = (profile: Profile | null | undefined) => {
  return Boolean(
    profile?.full_name && profile.birthdate && profile.city && profile.account_type
  );
};

function readOnboardingDraft(): OnboardingDraft | null {
  if (typeof window === "undefined") return null;

  try {
    const raw = readBrandStorage(window.localStorage, ONBOARDING_DRAFT_KEY);
    if (!raw) return null;

    const draft = JSON.parse(raw) as OnboardingDraft;
    if (draft.version !== 1 || !draft.updatedAt) return null;
    if (!["welcome", "mode", "location", "auth", "email-confirm", "role", "profile", "contact", "address", "summary"].includes(draft.step)) return null;
    if (![null, "signup", "signin"].includes(draft.mode) || typeof draft.email !== "string" || !draft.profileData) return null;
    if (!["fullName", "birthdate", "region", "companyName", "companyEmail", "companyMessage"].every(key => typeof draft.profileData[key as keyof OnboardingDraft["profileData"]] === "string")) return null;

    if (Date.now() - draft.updatedAt > DRAFT_MAX_AGE_MS) {
      removeBrandStorage(window.localStorage, ONBOARDING_DRAFT_KEY);
      return null;
    }

    return draft;
  } catch {
    clearOnboardingDraft();
    return null;
  }
}

function writeOnboardingDraft(draft: Omit<OnboardingDraft, "version" | "updatedAt">) {
  if (typeof window === "undefined") return;

  try {
    writeBrandStorage(window.localStorage, ONBOARDING_DRAFT_KEY, JSON.stringify({
      ...draft, version: 1, updatedAt: Date.now(),
    } satisfies OnboardingDraft));
  } catch {
    // Private browsing or a full storage quota must not block registration.
  }
}

function clearOnboardingDraft() {
  if (typeof window === "undefined") return;
  try { removeBrandStorage(window.localStorage, ONBOARDING_DRAFT_KEY); } catch { /* Storage is unavailable. */ }
}

function OnboardingStatus({ children }: { children: ReactNode }) {
  return <div role="status" className="onboarding-status"><Loader2 size={22} aria-hidden="true" className="animate-spin" />{children}</div>;
}

type FeedbackTone = "danger" | "success";

function OnboardingInlineFeedback({
  tone = "danger",
  children,
  className,
}: {
  tone?: FeedbackTone;
  children: ReactNode;
  className?: string;
}) {
  return (
    <div className={`onboarding-inline-feedback${className ? ` ${className}` : ""}`} data-tone={tone} role={tone === "danger" ? "alert" : "status"}>
      <div>{children}</div>
    </div>
  );
}

// Do not expose editable fields until the saved step and the client session agree.
const subscribeToHydration = () => () => {};

export function OnboardingWizard(props: OnboardingWizardProps) {
  const hydrated = useSyncExternalStore(subscribeToHydration, () => true, () => false);
  if (!hydrated) {
    const step = getOnboardingEntryStep({
      forcedStep: props.forcedStep ?? (props.familySetup ? "auth" : null),
      initialMode: props.initialMode,
    });
    return <OnboardingFrame step={step} mode={props.initialMode ?? null}>
      <OnboardingStatus>Dein Einstieg wird geladen …</OnboardingStatus>
    </OnboardingFrame>;
  }
  const key = [props.initialEmail, props.forcedStep, props.initialMode, props.familySetup, props.providerUpgrade, props.isJustVerified].join("|");
  return <OnboardingSession key={key} {...props} />;
}

function OnboardingSession({
  initialProfile,
  forcedStep = null,
  initialEmail = "",
  initialRegion = "",
  redirectTo,
  initialMode = null,
  isJustVerified = false,
  initialError = null,
  providerUpgrade = false,
  familySetup = false,
}: OnboardingWizardProps) {
  const router = useRouter();
  const safeRedirectTo = safeInternalRedirectOr(redirectTo, "/app-home");
  const [draft] = useState(() => {
    if (initialMode || providerUpgrade || familySetup) return null;
    const saved = readOnboardingDraft();
    if (initialEmail && normalizeEmail(saved?.email) !== normalizeEmail(initialEmail)) return null;
    return saved;
  });
  const [step, setStep] = useState<Step>(() => getOnboardingEntryStep({
    forcedStep: forcedStep ?? (familySetup ? "auth" : null), initialMode, draftStep: draft?.step,
  }));
  const [mode, setMode] = useState<AuthMode>(initialMode ?? draft?.mode ?? (familySetup ? "signup" : null));
  const [loading, setLoading] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [checkingRegion, setCheckingRegion] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(initialError);
  const [email, setEmail] = useState(draft?.email ?? initialEmail);
  const [password, setPassword] = useState("");
  const [resettingPassword, setResettingPassword] = useState(false);
  const [resetSuccess, setResetSuccess] = useState(false);
  const [passwordResetOpen, setPasswordResetOpen] = useState(false);
  const [passwordVisible, setPasswordVisible] = useState(false);
  const [editingFromSummary, setEditingFromSummary] = useState<OnboardingDraft["profileData"] | null>(null);
  const [emailConfirmed, setEmailConfirmed] = useState(false);
  const [checkingLink, setCheckingLink] = useState(isJustVerified && forcedStep === "email-confirm");
  const [codeMessage, setCodeMessage] = useState<string | null>(null);

  const [code, setCode] = useState("");
  const [codeError, setCodeError] = useState<string | null>(null);

  const {
    cooldown: resendCooldown,
    error: resendError,
    loading: resendLoading,
    resend: handleResendConfirmation,
    forceResend: forceResendConfirmation,
    markSent: markConfirmationEmailSent,
  } = useEmailResend(email, familySetup ? guardianReturnPath(safeRedirectTo) || "/guardian/access" : undefined);
  const mustChooseRole = mustChooseOnboardingRole(forcedStep, isJustVerified);

  // Initialwerte aus Session, Profil und lokalem Onboarding-Entwurf zusammenführen.
  const [profileData, setProfileData] = useState<OnboardingDraft["profileData"]>(() => ({
    role: providerUpgrade ? "adult" : mustChooseRole ? null
      : draft?.profileData.role ?? getInitialOnboardingRole({ profile: initialProfile, forcedStep, isJustVerified }),
    fullName: draft?.profileData.fullName ?? initialProfile?.full_name ?? "",
    birthdate: draft?.profileData.birthdate ?? initialProfile?.birthdate ?? "",
    region: draft?.profileData.region || initialProfile?.city || initialRegion || "",
    marketId: draft?.profileData.marketId || initialProfile?.market_id || null,
    companyName: draft?.profileData.companyName ?? "",
    companyEmail: draft?.profileData.companyEmail ?? "",
    companyMessage: draft?.profileData.companyMessage ?? "",
  }));
  const [providerAddress, setProviderAddress] = useState<ProviderOnboardingAddress | null>(() => {
    if (!initialProfile?.street || !initialProfile.house_number || !initialProfile.zip || !initialProfile.city || initialProfile.lat == null || initialProfile.lng == null) return null;
    return { street: initialProfile.street, houseNumber: initialProfile.house_number, city: initialProfile.city,
      zip: initialProfile.zip, latitude: initialProfile.lat, longitude: initialProfile.lng };
  });
  const providerSummaryStep = () => providerUpgrade && !providerAddress ? "address" as const : "summary" as const;
  const confirmationCheck = useRef<{ email: string; promise: Promise<boolean> } | null>(null);
  const confirmedEmailRef = useRef<string | null>(null);
  const confirmationEpoch = useRef(0);
  const confirmationTransition = useRef<ReturnType<typeof setTimeout> | null>(null);
  const saving = useRef(false);
  const verifyingCode = useRef(false);

  useEffect(() => () => {
    confirmationEpoch.current += 1;
    confirmationCheck.current = null;
    confirmedEmailRef.current = null;
    if (confirmationTransition.current) clearTimeout(confirmationTransition.current);
  }, [step, email]);

  useEffect(() => {
    if (mode === "signin" || editingFromSummary || familySetup || providerUpgrade) return;
    if (step === "welcome" && !email && !profileData.region && !profileData.role) {
      if (mode === "signup") clearOnboardingDraft();
      return;
    }

    writeOnboardingDraft({
      step,
      mode,
      email,
      profileData,
    });
  }, [email, mode, profileData, step, editingFromSummary, familySetup, providerUpgrade]);

  const handleVerifyCode = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (code.length < 8 || loading || resendLoading || verifyingCode.current) return;
    verifyingCode.current = true;
    setLoading(true);
    setCodeError(null);
    setCodeMessage(null);
    try {
      const { data, error } = await supabaseBrowser.auth.verifyOtp({
        email,
        token: code,
        type: 'signup'
      });
      if (error) throw new Error("Der Code ist ungültig oder abgelaufen. Prüfe ihn oder fordere einen neuen an.");
      const confirmed = await checkSessionAfterEmailConfirm(data.user ?? null);
      if (!confirmed) {
        throw new Error("Bestätigung war erfolgreich, aber die Sitzung konnte nicht übernommen werden. Bitte versuche es erneut.");
      }
    } catch (err: unknown) {
      setCodeError(getErrorMessage(err, "Der Code konnte nicht geprüft werden. Bitte versuche es erneut."));
    } finally {
      verifyingCode.current = false;
      setLoading(false);
    }
  };

  const checkSessionAfterEmailConfirm = useCallback(async (verifiedUser?: User | null) => {
    const expectedEmail = normalizeEmail(email);
    if (confirmedEmailRef.current === expectedEmail) return true;
    if (confirmationCheck.current?.email === expectedEmail) return confirmationCheck.current.promise;
    const epoch = confirmationEpoch.current;
    const check = async () => {
      let user = verifiedUser ?? null;

      for (let attempt = 0; attempt < 4; attempt += 1) {
        if (epoch !== confirmationEpoch.current) return false;
        if (user?.email_confirmed_at) {
          break;
        }

        const { data } = await supabaseBrowser.auth.getUser();
        user = data.user ?? user;
        if (!user?.email_confirmed_at) {
          await wait(250);
        }
      }

      if (!user || epoch !== confirmationEpoch.current) return false;

      const confirmedEmail = normalizeEmail(user.email);
      if (expectedEmail && confirmedEmail && confirmedEmail !== expectedEmail) {
        return false;
      }

      const { data: profile } = await supabaseBrowser
        .from("profiles")
        .select("*")
        .eq("id", user.id)
        .maybeSingle();

      if (epoch !== confirmationEpoch.current) return false;

      const profileTyped = profile as Profile | null;
      const isComplete = isProfileComplete(profileTyped);
      const isConfirmed = !!user.email_confirmed_at;

      if (isConfirmed && (familySetup || guardianReturnPath(safeRedirectTo))) {
        confirmedEmailRef.current = expectedEmail;
        clearOnboardingDraft();
        window.location.href = guardianReturnPath(safeRedirectTo) || "/guardian/access";
        return true;
      }

      if (isConfirmed && isComplete) {
        confirmedEmailRef.current = expectedEmail;
        setEmailConfirmed(true);
        clearOnboardingDraft();
        setCodeMessage("Code bestätigt. Du wirst weitergeleitet...");
        confirmationTransition.current = setTimeout(() => {
          if (epoch === confirmationEpoch.current) window.location.href = safeRedirectTo;
        }, 1000); // Give user a moment to see success
        return true;
      }

      if (isConfirmed) {
        confirmedEmailRef.current = expectedEmail;
        setEmailConfirmed(true);
        setCodeMessage("Code bestätigt. Bitte wähle jetzt deine Rolle.");
        confirmationTransition.current = setTimeout(() => {
          if (epoch !== confirmationEpoch.current) return;
          if (profileTyped) {
            setProfileData((prev) => ({
              ...prev,
              role: null,
              fullName: profileTyped.full_name || prev.fullName,
              birthdate: profileTyped.birthdate || prev.birthdate,
              region: profileTyped.city || prev.region,
              marketId: profileTyped.market_id || prev.marketId,
            }));
          } else {
            setProfileData((prev) => ({
              ...prev,
              role: null,
            }));
          }
          setStep("role");
        }, 1000);
        return true;
      }

      if (profileTyped) {
        setProfileData((prev) => ({
          ...prev,
          role: mustChooseRole ? null : inferOnboardingRole(profileTyped) || prev.role,
          fullName: profileTyped.full_name || prev.fullName,
          birthdate: profileTyped.birthdate || prev.birthdate,
          region: profileTyped.city || prev.region,
          marketId: profileTyped.market_id || prev.marketId,
        }));
      }
      return false;
    };
    const promise = check();
    confirmationCheck.current = { email: expectedEmail, promise };
    try {
      return await promise;
    } finally {
      if (confirmationCheck.current?.promise === promise) confirmationCheck.current = null;
    }
  }, [email, mustChooseRole, safeRedirectTo, familySetup, setEmailConfirmed, setCodeMessage, setStep, setProfileData]);

  useEffect(() => {
    if (step !== "email-confirm") return;

    let disposed = false;
    const deferredChecks = new Set<ReturnType<typeof setTimeout>>();
    const { data: { subscription } } = supabaseBrowser.auth.onAuthStateChange((event, session) => {
      if (event === "SIGNED_IN" || event === "TOKEN_REFRESHED") {
        if (session?.user.email_confirmed_at) {
          // Supabase holds its auth lock while notifying subscribers. Defer API
          // calls until this synchronous callback has released that lock.
          const timer = setTimeout(() => {
            deferredChecks.delete(timer);
            if (!disposed) void checkSessionAfterEmailConfirm(session.user).catch(() => {
              if (!disposed) setCodeError("Die Sitzung konnte nicht geprüft werden. Bitte versuche es erneut.");
            });
          }, 0);
          deferredChecks.add(timer);
        }
      }
    });

    const interval = setInterval(async () => {
      try {
        const { data: { session } } = await supabaseBrowser.auth.getSession();
        if (!disposed && session?.user.email_confirmed_at) {
          await checkSessionAfterEmailConfirm(session.user);
        }
      } catch {
        // A later poll or the explicit confirmation action can retry.
      }
    }, 3000);

    return () => {
      disposed = true;
      subscription.unsubscribe();
      clearInterval(interval);
      deferredChecks.forEach(clearTimeout);
    };
  }, [step, checkSessionAfterEmailConfirm]);

  useEffect(() => {
    if (!isJustVerified || step !== "email-confirm") return;
    let active = true;
    void checkSessionAfterEmailConfirm().then(confirmed => {
      if (active && !confirmed) setCodeError("Der Link ist abgelaufen. Melde dich an oder gib den Code aus der E-Mail ein.");
    }).catch(() => {
      if (active) setCodeError("Die Sitzung konnte nicht geprüft werden. Bitte versuche es erneut.");
    }).finally(() => { if (active) setCheckingLink(false); });
    return () => { active = false; };
  }, [isJustVerified, step, checkSessionAfterEmailConfirm]);

  const resumePendingEmailConfirmation = useCallback(async (sourceMode: AuthMode = mode || "signup") => {
    const nextMode = sourceMode || "signup";

    setCode("");
    setCodeError(null);
    setErrorMsg(null);
    setEmailConfirmed(false);
    if (!familySetup) writeOnboardingDraft({
      step: "email-confirm",
      mode: nextMode,
      email,
      profileData,
    });
    setMode(nextMode);
    setStep("email-confirm");

    const sent = await forceResendConfirmation("Neuer Bestätigungscode wurde gesendet.");
    setCodeMessage(
      sent
        ? null
        : "Wir haben dein Konto gefunden. Bitte bestätige deine E-Mail mit dem Code. Falls kein neuer Code ankommt, ist der Versand gleich erneut möglich.",
    );
  }, [email, familySetup, forceResendConfirmation, mode, profileData, setCode, setCodeError, setErrorMsg, setEmailConfirmed, setMode, setStep, setCodeMessage]);

  const handleSignIn = async () => {
    setLoading(true);
    setErrorMsg(null);
    setResetSuccess(false);

    try {
      const { error } = await signInWithEmail(email.trim(), password);

      if (error) {
        const message = error.message.toLowerCase();
        if (message.includes("email not confirmed") || message.includes("not confirmed")) {
          await resumePendingEmailConfirmation("signin");
          return;
        }

        setErrorMsg("Die Anmeldung war nicht möglich. Prüfe E-Mail-Adresse, Passwort und ob dein Account bereits bestätigt ist.");
        return;
      }

      clearOnboardingDraft();
      window.location.href = safeRedirectTo;
    } catch (err: unknown) {
      setErrorMsg(getErrorMessage(err, "Ein unerwarteter Fehler ist aufgetreten. Bitte versuche es noch einmal."));
    } finally {
      setLoading(false);
    }
  };

  const handleResetPassword = async () => {
    if (!email) {
      setErrorMsg("Bitte gib deine E-Mail oben ein, um das Passwort zurückzusetzen.");
      return;
    }
    setResettingPassword(true);
    setErrorMsg(null);
    try {
      const siteUrl = appOriginForHost(process.env.NEXT_PUBLIC_SITE_URL || window.location.origin, window.location.host);
      const callback = new URL("/auth/callback", siteUrl);
      const familyReturn = guardianReturnPath(safeRedirectTo);
      callback.searchParams.set("next", familyReturn ? `/auth/update-password?redirectTo=${encodeURIComponent(familyReturn)}` : "/auth/update-password");
      const { error } = await supabaseBrowser.auth.resetPasswordForEmail(email, { redirectTo: callback.href });
      if (error) throw error;
      setResetSuccess(true);
    } catch (err: unknown) {
      setErrorMsg(getErrorMessage(err, "Wir konnten leider keinen Link senden. Versuche es später nochmal."));
    } finally {
      setResettingPassword(false);
    }
  };

  const handleSignUp = async () => {
    setLoading(true);
    setErrorMsg(null);
    setEmailConfirmed(false);
    setCodeError(null);
    try {
      await import("@/components/payments/recipient-connect-lifecycle")
        .then(({ logoutRecipientConnectSessions }) => logoutRecipientConnectSessions())
        .catch(() => undefined);
      const { error: signOutError } = await supabaseBrowser.auth.signOut();
      if (signOutError) throw signOutError;

      const signUpData = {
        city: profileData.region,
        full_name: "",
        market_id: profileData.marketId
      };
      const callback = new URL("/auth/callback", window.location.origin);
      callback.searchParams.set("next", familySetup ? guardianReturnPath(safeRedirectTo) || "/guardian/access" : `/onboarding?redirectTo=${encodeURIComponent(safeRedirectTo)}`);
      const { error } = await signUpWithEmail(email.trim(), password, familySetup ? { signup_purpose: "family" } : signUpData, callback.toString());

      if (error?.message === "Error sending confirmation email") {
        throw new Error("Bestätigungs-E-Mail konnte nicht gesendet werden. Bitte versuche es später erneut oder kontaktiere den Support.");
      }

      if (error) throw error;

      markConfirmationEmailSent("Bestätigungs-E-Mail mit Code wurde gesendet.");
      setPassword("");
      setPasswordVisible(false);
      setCodeMessage(null);
      setStep("email-confirm");
    } catch (err: unknown) {
      setErrorMsg(getErrorMessage(err, "Registrierung fehlgeschlagen."));
    } finally {
      setLoading(false);
    }
  };

  const handleCompanyContact = () => {
    const error = getOnboardingCompanyError(profileData);
    if (error) {
      setErrorMsg(error);
      return;
    }
    setErrorMsg(null);
    setEditingFromSummary(null);
    setStep(editingFromSummary ? "summary" : "address");
  };

  const handleCompleteOnboarding = async () => {
    if (saving.current) return;
    saving.current = true;
    setIsSaving(true);
    setErrorMsg(null);

    try {
      if (!profileData.role) throw new Error("Keine Rolle ausgewählt.");
      const profileError = getOnboardingProfileError(profileData);
      if (profileError) throw new Error(`${profileError} Bitte prüfe „Profil bearbeiten“.`);
      if (!profileData.region || !profileData.marketId) throw new Error("Bitte prüfe deine Region noch einmal über „Region bearbeiten“.");
      if (profileData.role === "company") {
        const companyError = getOnboardingCompanyError(profileData);
        if (companyError) throw new Error(`${companyError} Bitte prüfe „Organisation bearbeiten“.`);
      }

      if (onboardingNeedsProviderAddress(profileData.role)) {
        const addressError = getProviderOnboardingAddressError(providerAddress);
        if (addressError) { setStep("address"); throw new Error(addressError); }
      }
      const { completeOnboarding } = await import("@/app/onboarding/actions");

      const result = await completeOnboarding({
        full_name: profileData.fullName.trim(),
        birthdate: profileData.birthdate,
        city: profileData.region.trim(),
        market_id: profileData.marketId,
        role: profileData.role === "senior" ? "adult" : profileData.role,
        address: onboardingNeedsProviderAddress(profileData.role) ? providerAddress ?? undefined : undefined,
        company_name: profileData.role === "company" ? profileData.companyName : undefined,
        company_email: profileData.role === "company" ? profileData.companyEmail : undefined,
        company_message: profileData.role === "company" ? profileData.companyMessage : undefined,
      });

      if (result.error) {
        throw new Error(result.error);
      }

      clearOnboardingDraft();
      window.location.href = safeRedirectTo;
    } catch (err: unknown) {
      setErrorMsg(getErrorMessage(err, "Speichern fehlgeschlagen. Bitte versuche es erneut."));
    } finally {
      saving.current = false;
      setIsSaving(false);
    }
  };

  const nextStep = () => {
    if (step === "auth") {
      if (loading || resettingPassword) return;
      if (mode === "signup") void handleSignUp();
      else void handleSignIn();
    } else if (step === "role") {
      if (!profileData.role) {
        setErrorMsg("Bitte wähle eine Rolle aus.");
        return;
      }
      if (editingFromSummary) {
        setEditingFromSummary(null);
        if (profileData.role === editingFromSummary.role) return setStep("summary");
        // A different role can have a different age limit and required fields.
        setProviderAddress(null);
      }
      setStep("profile");
    } else if (step === "profile") {
      const profileError = getOnboardingProfileError(profileData);
      if (profileError) {
        setErrorMsg(profileError);
        return;
      }

      setErrorMsg(null);
      setEditingFromSummary(null);
      setStep(editingFromSummary ? "summary" : getOnboardingProfileNextStep(profileData.role));
    }
  };

  const prevStep = () => {
    if (loading || resettingPassword || isSaving || checkingRegion || resendLoading) return;
    if (passwordResetOpen) {
      setPasswordResetOpen(false); setErrorMsg(null); setResetSuccess(false);
      return;
    }
    if (editingFromSummary) {
      setProfileData(editingFromSummary);
      setEditingFromSummary(null);
      setStep("summary");
      setErrorMsg(null);
      return;
    }
    if (step === "mode") {
      setStep("welcome");
    } else if (step === "location") {
      if (providerUpgrade) { router.push("/guardian/access"); return; }
      setStep("welcome");
    } else if (step === "auth") {
      if (familySetup) { router.push(guardianReturnPath(safeRedirectTo) || "/guardian/access"); return; }
      if (mode === "signup") {
        setStep("location");
      } else {
        setStep("welcome");
      }
    } else if (step === "email-confirm") {
      if (!emailConfirmed && !loading) {
        if (!mode) setMode("signin");
        setCode("");
        setCodeError(null);
        setCodeMessage(null);
        setStep("auth");
      }
    } else if (step === "profile") {
      setStep(providerUpgrade ? "location" : "role");
    } else if (step === "contact") {
      setStep("profile");
    } else if (step === "address") {
      setStep(profileData.role === "company" ? "contact" : "profile");
    } else if (step === "summary") {
      setStep(onboardingNeedsProviderAddress(profileData.role) ? "address" : "profile");
    }
    setErrorMsg(null);
  };

  const beginAuth = (nextMode: "signup" | "signin") => {
    if (loading || resettingPassword || isSaving) return;
    const familyReturn = guardianReturnPath(safeRedirectTo);
    if (!familySetup && nextMode === "signup" && familyReturn) {
      router.push(guardianSignupHref(familyReturn));
      return;
    }
    setMode(nextMode);
    setStep(familySetup || nextMode === "signin" ? "auth" : "location");
    setPassword("");
    setPasswordResetOpen(false);
    setPasswordVisible(false);
    setResetSuccess(false);
    setErrorMsg(null);
    setEditingFromSummary(null);
  };
  const editSummary = (nextStep: Step) => {
    setEditingFromSummary(profileData);
    setErrorMsg(null);
    setStep(nextStep);
  };
  const authBusy = loading || resettingPassword || isSaving || checkingRegion || resendLoading || checkingLink;
  const canGoBack = step !== "role" || Boolean(editingFromSummary);
  const progress = passwordResetOpen || editingFromSummary ? undefined : onboardingProgress(step, mode, familySetup, providerUpgrade);
  // Once the name passes validation, the remaining error belongs to the date fields.
  const showDateError = step === "profile" && !providerUpgrade && profileData.fullName.trim().length >= 2;
  const emailConfirmStatus = resendError || codeMessage;
  const emailConfirmStatusTone: FeedbackTone = resendError ? "danger" : "success";

  return (
    <OnboardingFrame step={step} mode={mode}
      view={passwordResetOpen ? "reset" : step === "auth" ? mode ?? step : step}
      progress={progress} busy={authBusy || (step === "email-confirm" && emailConfirmed)}
      onBack={canGoBack ? prevStep : undefined}>
      {initialError && errorMsg === initialError && step !== "auth" && <OnboardingInlineFeedback>{errorMsg}</OnboardingInlineFeedback>}
      <div className="onboarding-step-transition" key={step}>
        {(step === "welcome" || step === "mode") && (
          <div className="onboarding-entry-panel">
            <CardHeader title={<>Willkommen bei <span>JobBridge.</span></>}
              subtitle={<>Finde Taschengeldjobs in deiner Nähe <span>oder biete selbst einen Job an.</span></>} />
            <div className="onboarding-entry-actions">
              <button type="button" className="onboarding-primary" onClick={() => beginAuth("signup")}>
                Konto erstellen <ArrowRight size={20} aria-hidden="true" />
              </button>
              <button type="button" className="onboarding-secondary" onClick={() => beginAuth("signin")}>Anmelden</button>
            </div>
          </div>
        )}
        {step === "location" && (
          <div className="onboarding-step-panel">
            <LocationStep
              onBusyChange={setCheckingRegion}
              editing={Boolean(editingFromSummary)}
              initialRegion={profileData.marketId && profileData.region ? { city: profileData.region, marketId: profileData.marketId } : null}
              onComplete={(regionData) => {
                setProfileData((prev) => ({
                  ...prev,
                  region: regionData.city,
                  marketId: regionData.marketId,
                }));
                setStep(editingFromSummary ? "summary" : providerUpgrade ? providerSummaryStep() : "auth");
                setEditingFromSummary(null);
              }}
            />
          </div>
        )}
        {step === "auth" && (
          <div className="onboarding-step-panel">
            <CardHeader
              title={passwordResetOpen ? "Passwort zurücksetzen" : mode === "signup" ? "Konto erstellen" : "Anmelden"}
              subtitle={passwordResetOpen ? "Wir schicken dir einen Link, mit dem du ein neues Passwort festlegen kannst."
                : mode !== "signup" ? "Schön, dass du wieder da bist."
                : familySetup ? "Lege die Zugangsdaten für dein Familienkonto fest."
                : <>JobBridge ist in <strong>{profileData.region}</strong> verfügbar. Wir schicken dir gleich einen Code per E-Mail.</>}
            />
            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (passwordResetOpen) handleResetPassword();
                else nextStep();
              }}
              className="onboarding-details-form"
            >
              <div className="onboarding-field">
                <label htmlFor="auth-email">
                  E-Mail-Adresse
                </label>
                <input
                  id="auth-email"
                  name="email"
                  type="email"
                  autoComplete="email"
                  autoCapitalize="none"
                  autoCorrect="off"
                  spellCheck={false}
                  inputMode="email"
                  value={email}
                  onChange={(e) => { setEmail(e.target.value); setResetSuccess(false); setErrorMsg(null); }}
                  placeholder="name@beispiel.de"
                  required
                  disabled={loading || resettingPassword}
                />
              </div>
              {!passwordResetOpen && <div className="onboarding-field">
                <label htmlFor="auth-password">
                  Passwort
                </label>
                <div className="onboarding-password-field"><input
                  id="auth-password"
                  name="password"
                  type={passwordVisible ? "text" : "password"}
                  autoComplete={mode === "signup" ? "new-password" : "current-password"}
                  autoCapitalize="none"
                  autoCorrect="off"
                  spellCheck={false}
                  value={password}
                  onChange={(e) => { setPassword(e.target.value); setErrorMsg(null); }}
                  placeholder={mode === "signup" ? "Passwort wählen" : "Dein Passwort"}
                  aria-describedby={mode === "signup" ? "password-hint" : undefined}
                  required
                  minLength={mode === "signup" ? familySetup ? 10 : 6 : undefined}
                  maxLength={128}
                  disabled={loading || resettingPassword}
                />
                <button type="button" className="onboarding-password-toggle" aria-label={passwordVisible ? "Passwort verbergen" : "Passwort anzeigen"}
                  aria-pressed={passwordVisible} onClick={() => setPasswordVisible(visible => !visible)}>
                  {passwordVisible ? <EyeOff size={20} aria-hidden="true" /> : <Eye size={20} aria-hidden="true" />}
                </button></div>
                {mode === "signup" && <p id="password-hint" className="onboarding-field-hint">Mindestens {familySetup ? 10 : 6} Zeichen.</p>}
                {mode === "signin" && <div className="onboarding-password-help"><button type="button" className="onboarding-link" disabled={authBusy}
                  onClick={() => { setPasswordResetOpen(true); setPasswordVisible(false); setPassword(""); setErrorMsg(null); setResetSuccess(false); }}>Passwort vergessen?</button></div>}
              </div>}

              {resetSuccess ? (
                <OnboardingInlineFeedback tone="success">
                  Wir haben einen Link an <strong>{email}</strong> geschickt. Öffne ihn, um ein neues Passwort festzulegen.
                </OnboardingInlineFeedback>
              ) : errorMsg && <OnboardingInlineFeedback>{errorMsg}</OnboardingInlineFeedback>}

              {!resetSuccess && <div className="onboarding-auth-actions">
                <ButtonPrimary type="submit" className="onboarding-primary" loading={loading || resettingPassword}>
                  {passwordResetOpen ? "Link anfordern" : mode === "signup" ? "Konto erstellen" : "Anmelden"}
                  <ArrowRight size={20} aria-hidden="true" />
                </ButtonPrimary>
              </div>}
              <div className="onboarding-switch">
                {!passwordResetOpen && (mode === "signup" ? "Schon ein Konto? " : "Noch kein Konto? ")}
                <button type="button" className="onboarding-link" disabled={authBusy}
                  onClick={() => passwordResetOpen ? prevStep() : beginAuth(mode === "signup" ? "signin" : "signup")}>
                  {passwordResetOpen ? "Zurück zur Anmeldung" : mode === "signup" ? "Anmelden"
                    : familySetup || guardianReturnPath(safeRedirectTo) ? "Familienkonto erstellen" : "Konto erstellen"}
                </button>
              </div>

            </form>
          </div>
        )}
        {step === "email-confirm" && (
          <div className="onboarding-step-panel">
            {emailConfirmed || checkingLink ? (
              <div role="status">
                <CardHeader title={emailConfirmed ? "E-Mail bestätigt" : "E-Mail wird geprüft …"}
                  subtitle={emailConfirmed ? "Es geht gleich weiter." : undefined} />
              </div>
            ) : (
              <>
                <CardHeader title="Bestätige deine E-Mail"
                  subtitle={<>Gib den achtstelligen Code ein, den wir an <strong>{email}</strong> geschickt haben.</>} />
                <form onSubmit={handleVerifyCode} className="onboarding-code-form" aria-busy={loading || resendLoading}>
                  <div className="onboarding-field">
                    <label htmlFor="email-confirmation-code">Bestätigungscode</label>
                    <input id="email-confirmation-code" type="text" inputMode="numeric"
                      autoComplete="one-time-code" aria-invalid={Boolean(codeError)}
                      pattern="[0-9]{8}" placeholder="12345678" value={code}
                      disabled={loading || resendLoading} required
                      onChange={event => {
                        setCode(event.target.value.replace(/\D/g, "").slice(0, 8));
                        setCodeError(null);
                        setCodeMessage(null);
                      }} />
                  </div>
                  {codeError ? <OnboardingInlineFeedback>{codeError}</OnboardingInlineFeedback>
                    : emailConfirmStatus && <OnboardingInlineFeedback tone={emailConfirmStatusTone}>{emailConfirmStatus}</OnboardingInlineFeedback>}
                  <ButtonPrimary type="submit" className="onboarding-primary" loading={loading}
                    disabled={resendLoading || code.length !== 8}>
                    Code prüfen <ArrowRight size={20} aria-hidden="true" />
                  </ButtonPrimary>
                  <ButtonSecondary className="onboarding-secondary" loading={resendLoading}
                    onClick={async () => {
                      setCodeError(null);
                      setCodeMessage(null);
                      if (await handleResendConfirmation()) {
                        setCode("");
                        setCodeMessage("Wir haben dir einen neuen Code geschickt.");
                      }
                    }}
                    disabled={resendCooldown > 0 || resendLoading || loading}>
                    {resendCooldown > 0 ? `Code erneut senden (${resendCooldown} s)` : "Code erneut senden"}
                  </ButtonSecondary>
                </form>
              </>
            )}
          </div>
        )}
        {step === "role" && (
          <div className="onboarding-step-panel">
            <CardHeader
              title="Wie möchtest du JobBridge nutzen?"
            />

            <div className="onboarding-roles">
              {[
                {
                  value: "youth" as OnboardingRole,
                  title: "Jobs finden",
                  description: "Ich bin 14 bis 20 Jahre alt und suche einen Taschengeldjob.",
                  icon: <BriefcaseBusiness size={22} aria-hidden="true" />,
                },
                {
                  value: "adult" as OnboardingRole,
                  title: "Privatperson oder Elternteil",
                  description: "Ich möchte Jobs anbieten oder eine Elternfreigabe erteilen. Ab 18 Jahren.",
                  icon: <HandHeart size={22} aria-hidden="true" />,
                },
                {
                  value: "company" as OnboardingRole,
                  title: "Organisation oder Unternehmen",
                  description: "Ich biete im Namen einer Organisation Jobs an. Ab 18 Jahren.",
                  icon: <Building2 size={22} aria-hidden="true" />,
                },
              ].map((role) => {
                const active = profileData.role === role.value;
                return (
                  <ChoiceTile
                    key={role.value}
                    onClick={() => {
                      setProfileData((prev) => ({ ...prev, role: role.value }));
                      setErrorMsg(null);
                    }}
                    selected={active}
                  >
                    <div className="flex items-start gap-4">
                      <div className="onboarding-option-icon">
                        {role.icon}
                      </div>
                      <div className="min-w-0 flex-1 space-y-1">
                        <div className="onboarding-option-title">
                          {role.title}
                        </div>
                        <div className="onboarding-option-text">
                          {role.description}
                        </div>
                      </div>
                    </div>
                  </ChoiceTile>
                );
              })}
            </div>

            {errorMsg && (
              <OnboardingInlineFeedback className="mb-6">
                {errorMsg}
              </OnboardingInlineFeedback>
            )}

            <ButtonPrimary onClick={nextStep} disabled={!profileData.role} className="onboarding-primary">
              Weiter
            </ButtonPrimary>
          </div>
        )}
        {step === "profile" && (
          <div className="onboarding-step-panel">
            <CardHeader
              title="Dein Profil"
              subtitle="Gib deinen Namen und dein Geburtsdatum an."
            />
            <form
              onSubmit={(e) => {
                e.preventDefault();
                nextStep();
              }}
              className="onboarding-details-form"
            >
              <div className="onboarding-field">
                <label htmlFor="profile-full-name">
                  Vollständiger Name
                </label>
                <input
                  type="text"
                  id="profile-full-name"
                  name="name"
                  autoComplete="name"
                  value={profileData.fullName}
                  onChange={(e) => {
                    setProfileData((prev) => ({ ...prev, fullName: e.target.value }));
                    setErrorMsg(null);
                  }}
                  maxLength={120}
                  placeholder="Vor- und Nachname"
                  required
                />
              </div>
              <div>
                <p className="onboarding-field-label">Geburtsdatum</p>
                {providerUpgrade ? <input
                  aria-label="Geburtsdatum"
                  value={new Date(`${profileData.birthdate}T12:00:00`).toLocaleDateString("de-DE", { day: "2-digit", month: "2-digit", year: "numeric" })}
                  readOnly
                  aria-readonly="true"
                /> : <CinematicDateInput
                  value={profileData.birthdate}
                  role={profileData.role}
                  error={showDateError ? errorMsg ?? undefined : undefined}
                  onChange={(val) => {
                    setProfileData((prev) => ({ ...prev, birthdate: val }));
                    setErrorMsg(null);
                  }}
                />}
                <p className="onboarding-field-hint">
                  {providerUpgrade ? "Aus deinem Elternkonto übernommen." : "Für die Prüfung der Altersvoraussetzungen."}
                </p>
              </div>
              {errorMsg && !showDateError && <OnboardingInlineFeedback>{errorMsg}</OnboardingInlineFeedback>}
              <div className="onboarding-details-actions">
                <ButtonPrimary type="submit" className="onboarding-primary">
                  {editingFromSummary ? "Änderungen übernehmen" : "Weiter"}
                </ButtonPrimary>
              </div>
            </form>
          </div>
        )}
        {step === "contact" && (
          <div className="onboarding-step-panel">
            <CardHeader
              title="Deine Organisation"
              subtitle="Hinterlege die Kontaktdaten deines Unternehmens."
            />
            <form
              onSubmit={(e) => {
                e.preventDefault();
                handleCompanyContact();
              }}
              className="onboarding-details-form"
            >
              <div className="onboarding-field">
                <label htmlFor="company-name">
                  Firmenname / Organisation
                </label>
                <input
                  id="company-name"
                  name="organization"
                  type="text"
                  autoComplete="organization"
                  value={profileData.companyName}
                  onChange={(e) =>
                    setProfileData((prev) => ({ ...prev, companyName: e.target.value }))
                  }
                  maxLength={160}
                  placeholder="Musterfirma GmbH"
                  required
                />
              </div>
              <div className="onboarding-field">
                <label htmlFor="company-email">
                  E-Mail-Adresse
                </label>
                <input
                  id="company-email"
                  name="email"
                  type="email"
                  autoComplete="email"
                  autoCapitalize="none"
                  autoCorrect="off"
                  spellCheck={false}
                  inputMode="email"
                  value={profileData.companyEmail}
                  onChange={(e) =>
                    setProfileData((prev) => ({ ...prev, companyEmail: e.target.value }))
                  }
                  placeholder="kontakt@firma.de"
                  required
                />
              </div>
              <div className="onboarding-field">
                <label htmlFor="company-message">
                  Nachricht
                </label>
                <textarea
                  id="company-message"
                  name="message"
                  value={profileData.companyMessage}
                  onChange={(e) =>
                    setProfileData((prev) => ({ ...prev, companyMessage: e.target.value }))
                  }
                  maxLength={2000}
                  rows={3}
                  placeholder="Welche Jobs möchtest du anbieten?"
                  required
                />
              </div>
              {errorMsg && <OnboardingInlineFeedback>{errorMsg}</OnboardingInlineFeedback>}
              <div className="onboarding-details-actions">
                <ButtonPrimary type="submit" className="onboarding-primary" loading={isSaving}>
                  {editingFromSummary ? "Änderungen übernehmen" : "Weiter zur Adresse"}
                </ButtonPrimary>
              </div>
            </form>
          </div>
        )}

        {step === "address" && (
          <ProviderAddressStep initialAddress={providerAddress} company={profileData.role === "company"}
            onComplete={address => { setProviderAddress(address); setEditingFromSummary(null); setErrorMsg(null); setStep("summary"); }} />
        )}
        {step === "summary" && (
          <div className="onboarding-step-panel">
            <CardHeader
              title="Deine Angaben"
              subtitle="Prüfe kurz, ob alles stimmt."
            />
            {isSaving ? (
              <OnboardingStatus>Profil wird gespeichert …</OnboardingStatus>
            ) : (
              <>
                <dl className="onboarding-summary-list">
                  <div className="onboarding-summary-row">
                    <div>
                      <dt>Rolle</dt>
                      <dd>{profileData.role === "youth" ? "Jobs finden" : profileData.role === "adult" || profileData.role === "senior" ? "Privatperson oder Elternteil" : "Organisation oder Unternehmen"}</dd>
                      {profileData.role === "youth" && <dd className="onboarding-summary-meta">14–20 Jahre</dd>}
                    </div>
                    {!providerUpgrade && <button type="button" className="onboarding-icon-button onboarding-summary-edit" onClick={() => editSummary("role")} aria-label="Rolle bearbeiten" title="Rolle bearbeiten"><Pencil aria-hidden="true" /></button>}
                  </div>
                  <div className="onboarding-summary-row">
                    <div>
                      <dt>Profil</dt>
                      <dd>{profileData.fullName}</dd>
                      <dd className="onboarding-summary-meta">{profileData.birthdate ? new Date(`${profileData.birthdate}T12:00:00`).toLocaleDateString("de-DE", { day: "2-digit", month: "2-digit", year: "numeric" }) : "Geburtsdatum fehlt"}</dd>
                    </div>
                    <button type="button" className="onboarding-icon-button onboarding-summary-edit" onClick={() => editSummary("profile")} aria-label="Profil bearbeiten" title="Profil bearbeiten"><Pencil aria-hidden="true" /></button>
                  </div>
                  <div className="onboarding-summary-row">
                    <div><dt>Region</dt><dd>{profileData.region || "Bitte eine Region wählen"}</dd></div>
                    <button type="button" className="onboarding-icon-button onboarding-summary-edit" onClick={() => editSummary("location")} aria-label="Region bearbeiten" title="Region bearbeiten"><Pencil aria-hidden="true" /></button>
                  </div>
                  {onboardingNeedsProviderAddress(profileData.role) && <div className="onboarding-summary-row">
                    <div><dt>{profileData.role === "company" ? "Geschäftsadresse" : "Private Adresse"}</dt><dd>{providerAddress ? `${providerAddress.street} ${providerAddress.houseNumber}` : "Bitte Adresse ergänzen"}</dd>
                      {providerAddress && <dd className="onboarding-summary-meta">{providerAddress.zip} {providerAddress.city}</dd>}</div>
                    <button type="button" className="onboarding-icon-button onboarding-summary-edit" onClick={() => editSummary("address")} aria-label="Adresse bearbeiten" title="Adresse bearbeiten"><Pencil aria-hidden="true" /></button>
                  </div>}
                  {profileData.role === "company" && <div className="onboarding-summary-row">
                    <div><dt>Organisation</dt><dd>{profileData.companyName}</dd><dd className="onboarding-summary-meta">{profileData.companyEmail}</dd>{profileData.companyMessage && <dd className="onboarding-summary-meta">{profileData.companyMessage}</dd>}</div>
                    <button type="button" className="onboarding-icon-button onboarding-summary-edit" onClick={() => editSummary("contact")} aria-label="Organisation bearbeiten" title="Organisation bearbeiten"><Pencil aria-hidden="true" /></button>
                  </div>}
                </dl>
                {profileData.role === "youth" && (ageInBerlin(profileData.birthdate) ?? 18) < 18 && <div className="onboarding-summary-note"><ShieldCheck aria-hidden="true" /><p>Vor deiner ersten Bewerbung brauchst du eine Elternfreigabe. Du kannst sie nach der Registrierung in deinem Konto anfordern.</p></div>}
                {errorMsg && <OnboardingInlineFeedback>{errorMsg}</OnboardingInlineFeedback>}
                <div className="onboarding-summary-actions">
                  <ButtonPrimary onClick={handleCompleteOnboarding} className="onboarding-primary" loading={isSaving}>
                    Profil speichern und starten
                  </ButtonPrimary>
                </div>
              </>
            )}
          </div>
        )}
      </div>
    </OnboardingFrame>
  );
}
