import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { OnboardingFrame } from "@/components/onboarding/OnboardingFrame";
import { BRAND_SUPPORT_EMAIL } from "@/lib/constants";

vi.mock("@/components/onboarding/JobExamples", () => ({ JobExamples: () => null }));

describe("onboarding help", () => {
  it.each([
    { step: "welcome", mode: null },
    { step: "location", mode: "signup" },
    { step: "auth", mode: "signin" },
  ] as const)("keeps support available on $step and marks assisted signup as upcoming", props => {
    const html = renderToStaticMarkup(<OnboardingFrame {...props}>{null}</OnboardingFrame>);
    const target = html.match(/popovertarget="([^"]+)"/i)?.[1];
    expect(target).toBeTruthy();
    const panel = html.match(/<div\b[^>]*popover="auto"[^>]*>/)?.[0];
    expect(panel).toContain(`id="${target}"`);
    expect(html).toContain(`href="mailto:${BRAND_SUPPORT_EMAIL}"`);
    const assisted = html.match(/<button\b[^>]*>.*?<\/button>/g)?.find(button => button.includes("Begleitete Registrierung"));
    expect(assisted).toContain("disabled");
    expect(assisted).toContain("Bald verfügbar");
    expect(html).not.toMatch(/FAQ/i);
  });
});
