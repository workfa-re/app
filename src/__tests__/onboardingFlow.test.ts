import { describe, expect, it } from "vitest";
import { getInitialOnboardingRole, getOnboardingEntryStep, getOnboardingProfileNextStep, mustChooseOnboardingRole, onboardingNeedsProviderAddress, onboardingProgress } from "@/lib/onboardingFlow";
import type { Profile } from "@/lib/types";

const defaultedJobSeekerProfile = {
  id: "user-1",
  account_type: "job_seeker",
  provider_kind: null,
} as Profile;

describe("onboarding entry and resumption", () => {
  it("opens sign-in directly even when an unfinished registration exists", () => {
    expect(getOnboardingEntryStep({ initialMode: "signin", draftStep: "profile" })).toBe("auth");
  });

  it("starts an explicit registration with the regional availability check", () => {
    expect(getOnboardingEntryStep({ initialMode: "signup", draftStep: "email-confirm" })).toBe("location");
  });

  it("keeps the server-required confirmation and profile states ahead of public entry preferences", () => {
    expect(getOnboardingEntryStep({ forcedStep: "email-confirm", initialMode: "signin" })).toBe("email-confirm");
    expect(getOnboardingEntryStep({ forcedStep: "role", initialMode: "signup" })).toBe("role");
  });

  it("resumes a registration without imposing the old account-choice screen", () => {
    expect(getOnboardingEntryStep({ draftStep: "mode" })).toBe("welcome");
    expect(getOnboardingEntryStep({ draftStep: "profile" })).toBe("profile");
    expect(getOnboardingEntryStep({})).toBe("welcome");
  });
});

describe("onboarding role selection", () => {
  it("does not treat the database job_seeker default as an explicit role after email confirmation", () => {
    expect(
      getInitialOnboardingRole({
        profile: defaultedJobSeekerProfile,
        forcedStep: "email-confirm",
        isJustVerified: true,
      }),
    ).toBeNull();
  });

  it("forces the role screen for incomplete authenticated profiles", () => {
    expect(mustChooseOnboardingRole("role", false)).toBe(true);
    expect(
      getInitialOnboardingRole({
        profile: defaultedJobSeekerProfile,
        forcedStep: "role",
        isJustVerified: false,
      }),
    ).toBeNull();
  });

  it("can still infer a role outside the forced onboarding path", () => {
    expect(
      getInitialOnboardingRole({
        profile: defaultedJobSeekerProfile,
        forcedStep: null,
        isJustVerified: false,
      }),
    ).toBe("youth");
  });
});


describe("address collection stays specific to providers", () => {
  it("takes young jobseekers straight to the summary without requiring a home address", () => {
    expect(onboardingNeedsProviderAddress("youth")).toBe(false);
    expect(getOnboardingProfileNextStep("youth")).toBe("summary");
  });
  it("collects a private address for adult providers and contact details before a business address", () => {
    expect(onboardingNeedsProviderAddress("adult")).toBe(true);
    expect(getOnboardingProfileNextStep("adult")).toBe("address");
    expect(onboardingNeedsProviderAddress("company")).toBe(true);
    expect(getOnboardingProfileNextStep("company")).toBe("contact");
  });
});

describe("onboarding progress", () => {
  it("only counts registration steps", () => {
    expect(onboardingProgress("welcome", null)).toBeUndefined();
    expect(onboardingProgress("auth", "signin")).toBeUndefined();
    expect(onboardingProgress("location", "signup")).toEqual({ current: 1, total: 4, label: "Ort" });
    expect(onboardingProgress("email-confirm", "signup")).toEqual(onboardingProgress("auth", "signup"));
    expect(onboardingProgress("summary", "signup")).toEqual({ current: 4, total: 4, label: "Übersicht" });
  });

  it.each(["role", "profile", "contact", "address"] as const)("keeps %s in the profile section regardless of role", step => {
    expect(onboardingProgress(step, "signup")).toEqual({ current: 3, total: 4, label: "Profil" });
  });

  it("keeps family registration and provider upgrades on their own shorter paths", () => {
    expect(onboardingProgress("auth", "signup", true)).toEqual({ current: 1, total: 2, label: "Konto" });
    expect(onboardingProgress("email-confirm", "signup", true)).toEqual({ current: 2, total: 2, label: "Bestätigung" });
    expect(onboardingProgress("address", null, false, true)).toEqual({ current: 2, total: 3, label: "Profil" });
    expect(onboardingProgress("summary", null, false, true)).toEqual({ current: 3, total: 3, label: "Übersicht" });
    expect(onboardingProgress("auth", null, false, true)).toBeUndefined();
  });
});
