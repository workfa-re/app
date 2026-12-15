import type { OnboardingRole, Profile } from "@/lib/types";

export type OnboardingStep =
  | "location"
  | "welcome"
  | "mode"
  | "auth"
  | "email-confirm"
  | "role"
  | "profile"
  | "contact"
  | "address"
  | "summary";

export function onboardingNeedsProviderAddress(role: OnboardingRole | null | undefined) {
  return role === "adult" || role === "senior" || role === "company";
}

export function getOnboardingProfileNextStep(role: OnboardingRole | null): OnboardingStep {
  return role === "company" ? "contact" : onboardingNeedsProviderAddress(role) ? "address" : "summary";
}

export function getOnboardingEntryStep({ forcedStep, initialMode, draftStep }: {
  forcedStep?: OnboardingStep | null;
  initialMode?: "signup" | "signin" | null;
  draftStep?: OnboardingStep;
}): OnboardingStep {
  if (forcedStep) return forcedStep;
  if (initialMode === "signin") return "auth";
  if (initialMode === "signup") return "location";
  if (!draftStep || draftStep === "mode") return "welcome";
  return draftStep;
}

export function mustChooseOnboardingRole(forcedStep: OnboardingStep | null | undefined, isJustVerified: boolean) {
  return forcedStep === "role" || forcedStep === "email-confirm" || isJustVerified;
}

export function inferOnboardingRole(profile: Profile | null | undefined): OnboardingRole | null {
  if (!profile?.account_type) return null;
  if (profile.account_type === "job_seeker") return "youth";
  if (profile.account_type === "job_provider") {
    return profile.provider_kind === "company" ? "company" : "adult";
  }
  return null;
}

export function getInitialOnboardingRole({
  profile,
  forcedStep,
  isJustVerified,
}: {
  profile: Profile | null | undefined;
  forcedStep: OnboardingStep | null | undefined;
  isJustVerified: boolean;
}) {
  return mustChooseOnboardingRole(forcedStep, isJustVerified) ? null : inferOnboardingRole(profile);
}

/** Group the variable role-specific forms under one stable progress label. */
export function onboardingProgress(step: OnboardingStep, mode: "signup" | "signin" | null, family = false, upgrade = false) {
  if (step === "welcome" || step === "mode" || (step === "auth" && mode === "signin")) return;
  if (family) {
    return step === "email-confirm"
      ? { current: 2, total: 2, label: "Bestätigung" }
      : { current: 1, total: 2, label: "Konto" };
  }
  const stages = upgrade ? ["Ort", "Profil", "Übersicht"] : ["Ort", "Konto", "Profil", "Übersicht"];
  const label = step === "location" ? "Ort" : step === "auth" || step === "email-confirm" ? "Konto"
    : step === "summary" ? "Übersicht" : "Profil";
  const index = stages.indexOf(label);
  if (index < 0) return;
  return { current: index + 1, total: stages.length, label };
}
