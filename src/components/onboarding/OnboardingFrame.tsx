"use client";

import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import Image from "next/image";
import Link from "next/link";
import { ArrowLeft, ArrowUpRight, Check, ChevronRight, CircleHelp, Headphones, Info, Route, Scale, X } from "lucide-react";
import type { OnboardingStep } from "@/lib/onboardingFlow";
import { BRAND_SUPPORT_EMAIL } from "@/lib/constants";
import { JobExamples } from "./JobExamples";
import { OnboardingThemeToggle } from "./OnboardingThemeToggle";

type AuthMode = "signup" | "signin" | null;

export function OnboardingHeading({ title, subtitle }: {
  title: ReactNode;
  subtitle?: ReactNode;
}) {
  return <div className="onboarding-step-heading">
    <h1 tabIndex={-1}>{title}</h1>
    {subtitle && <p>{subtitle}</p>}
  </div>;
}

export function OnboardingChoice({ children, onClick, selected, className, disabled }: {
  children: ReactNode;
  onClick?: () => void;
  selected?: boolean;
  className?: string;
  disabled?: boolean;
}) {
  return <button type="button" onClick={onClick} disabled={disabled}
    aria-pressed={Boolean(selected)} className={`onboarding-option ${className ?? ""}`}>
    <span className="onboarding-option-body">{children}</span>
    <span className="onboarding-option-check" aria-hidden="true">
      {selected && <Check size={14} />}
    </span>
  </button>;
}

const artwork: Partial<Record<OnboardingStep, string>> = {
  location: "nachbarschaft", auth: "post", "email-confirm": "post",
  role: "zusammen", profile: "notizbuch", contact: "jobangebot",
  address: "nachbarschaft", summary: "checkliste",
};

const helpText: Partial<Record<OnboardingStep, string>> = {
  location: "Gib einen Ort oder eine fünfstellige Postleitzahl ein und wähle den passenden Vorschlag.",
  auth: "Verwende eine E-Mail-Adresse, auf die du Zugriff hast. Du brauchst sie auch, wenn du dein Passwort vergisst.",
  "email-confirm": "Schau auch im Spam-Ordner nach. Wenn du mehrere Codes angefordert hast, verwende den neuesten.",
  role: "Wähle, ob du Jobs suchst oder anbietest. Bis zum Speichern kannst du deine Wahl noch ändern.",
  address: "Wähle deine Straße aus den Vorschlägen. Falls die Hausnummer fehlt, kannst du sie anschließend ergänzen.",
  summary: "Über den Stift neben einem Eintrag kannst du ihn vor dem Speichern ändern.",
};

export function OnboardingFrame({ step, mode, children, onBack, busy, progress, view = step }: {
  step: OnboardingStep;
  mode: AuthMode;
  children: ReactNode;
  onBack?: () => void;
  busy?: boolean;
  progress?: { current: number; total: number; label: string };
  view?: string;
}) {
  const helpRef = useRef<HTMLDivElement>(null);
  const helpButtonRef = useRef<HTMLButtonElement>(null);
  const helpId = useId();
  const workspaceRef = useRef<HTMLElement>(null);
  const lastStepRef = useRef(view);
  const [helpOpen, setHelpOpen] = useState(false);

  useEffect(() => {
    if (lastStepRef.current === view) return;
    lastStepRef.current = view;
    const workspace = workspaceRef.current;
    if (!workspace || workspace.contains(document.activeElement)) return;
    (workspace.querySelector("h1") ?? workspace).focus({ preventScroll: true });
    window.scrollTo({ top: 0, behavior: "instant" });
  }, [view]);

  const positionHelp = () => {
    const button = helpButtonRef.current;
    const panel = helpRef.current;
    if (!button || !panel) return;
    const rect = button.getBoundingClientRect();
    const viewport = document.documentElement.clientWidth;
    const width = Math.min(360, viewport - 32);
    // Keep the form visible on wide screens. On phones, unfold below the trigger.
    const beside = rect.right + 12 + width <= viewport - 16;
    const left = beside ? rect.right + 12 : Math.max(16, Math.min(rect.right - width, viewport - width - 16));
    const top = Math.max(16, beside ? rect.top : rect.bottom + 12);
    panel.style.setProperty("--help-left", `${left}px`);
    panel.style.setProperty("--help-top", `${top}px`);
    panel.style.setProperty("--help-origin", `${rect.left + rect.width / 2 - left}px ${rect.top + rect.height / 2 - top}px`);
  };

  useEffect(() => {
    if (!helpOpen) return;
    window.addEventListener("resize", positionHelp);
    window.addEventListener("scroll", positionHelp);
    return () => {
      window.removeEventListener("resize", positionHelp);
      window.removeEventListener("scroll", positionHelp);
    };
  }, [helpOpen]);

  const entry = step === "welcome" || step === "mode";
  const illustration = artwork[step];

  return <div className="onboarding-canvas">
    <div className="onboarding-experience" data-step={step} data-entry={entry} data-mode={mode ?? "welcome"}>
      <a className="onboarding-skip-link" href="#onboarding-content">Zum Inhalt</a>
      <header className="onboarding-topbar">
        <a href="https://jobbridge.app/" className="onboarding-brand" aria-label="JobBridge Startseite">
          <span className="onboarding-brand-symbol" aria-hidden="true" />
          JobBridge
        </a>
        <nav className="onboarding-top-actions" aria-label="Darstellung und Hilfe">
          <OnboardingThemeToggle />
          <button ref={helpButtonRef} className="onboarding-help-button" type="button" aria-label="Hilfe"
            aria-haspopup="dialog" aria-expanded={helpOpen} aria-controls={helpId} popoverTarget={helpId}
            onClick={positionHelp}>
            <CircleHelp size={21} strokeWidth={1.8} aria-hidden="true" />
          </button>
        </nav>
      </header>

      {!entry && (onBack || progress) && <div className="onboarding-navigation">
        {onBack && <button className="onboarding-back-button" type="button" disabled={busy} onClick={onBack}>
          <ArrowLeft size={19} aria-hidden="true" /> Zurück
        </button>}
        {progress && <div className="onboarding-progress" role="progressbar" aria-label="Registrierung"
          aria-valuemin={1} aria-valuemax={progress.total} aria-valuenow={progress.current}
          aria-valuetext={`${progress.label}, Abschnitt ${progress.current} von ${progress.total}`}>
          <span aria-hidden="true">
            {Array.from({ length: progress.total }, (_, i) => <i key={i} data-active={i < progress.current} />)}
          </span>
          {progress.label}
        </div>}
      </div>}

      <main id="onboarding-content" className="onboarding-main">
        <section ref={workspaceRef} className="onboarding-workspace" tabIndex={-1} aria-label="Dein Einstieg bei JobBridge">
          {illustration && <Image alt="" loading="eager" className="onboarding-art" data-art={illustration}
            src={`/media/onboarding/illustrations/${illustration}.svg`} width={330} height={136} />}
          {children}
        </section>
      </main>

      <JobExamples entry={entry} helpOpen={helpOpen} />

      <footer className="onboarding-legal">
        <Link prefetch={false} href="/legal/impressum">Impressum</Link>
        <Link prefetch={false} href="/legal/datenschutz">Datenschutz</Link>
      </footer>

      <div ref={helpRef} id={helpId} popover="auto" className="onboarding-help-popover" role="dialog"
        aria-labelledby={`${helpId}-title`}
        onToggle={event => {
          const panel = event.currentTarget;
          const open = event.newState === "open";
          setHelpOpen(open);
          if (open) {
            panel.scrollTop = 0;
            panel.querySelector<HTMLElement>("[data-help-focus]")?.focus({ preventScroll: true });
          } else if (panel.contains(document.activeElement) || document.activeElement === document.body) {
            helpButtonRef.current?.focus({ preventScroll: true });
          }
        }}
        onPointerMove={event => {
          if (event.pointerType !== "mouse") return;
          const panel = event.currentTarget;
          const rect = panel.getBoundingClientRect();
          panel.style.setProperty("--glass-x", `${event.clientX - rect.left}px`);
          panel.style.setProperty("--glass-y", `${event.clientY - rect.top}px`);
        }}>
        <header>
          <h2 id={`${helpId}-title`}>Hilfe &amp; Support</h2>
          <button type="button" className="onboarding-icon-button" aria-label="Hilfe schließen" popoverTarget={helpId} popoverTargetAction="hide"><X size={20} aria-hidden="true" /></button>
        </header>
        {helpText[step] && <p>{helpText[step]}</p>}
        <a className="onboarding-support-action" data-help-focus href={`mailto:${BRAND_SUPPORT_EMAIL}`}>
          <Headphones aria-hidden="true" />
          <span>Support kontaktieren<small>{BRAND_SUPPORT_EMAIL}</small></span>
          <ArrowUpRight aria-hidden="true" />
        </a>
        <button type="button" className="onboarding-support-action" disabled>
          <Route aria-hidden="true" />
          <span>Begleitete Registrierung<small>Bald verfügbar</small></span>
        </button>
        <div className="onboarding-help-resources">
          <a className="onboarding-support-action" href="https://jobbridge.app/plattform">
            <Info aria-hidden="true" />So funktioniert JobBridge<ArrowUpRight aria-hidden="true" />
          </a>
          <Link className="onboarding-support-action" href="/legal" prefetch={false}>
            <Scale aria-hidden="true" />Rechtliches<ChevronRight aria-hidden="true" />
          </Link>
        </div>
      </div>
    </div>
  </div>;
}
