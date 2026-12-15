"use client";

import { useEffect, useId, useState } from "react";
import { ArrowRight, Loader2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { LocationAutocomplete, type LocationDetails } from "@/components/ui/LocationAutocomplete";
import { OnboardingHeading } from "./OnboardingFrame";

export type CheckedRegion = { city: string; marketId: string };

type LocationStepProps = {
  onComplete: (region: CheckedRegion) => void;
  initialRegion: CheckedRegion | null;
  onBusyChange: (busy: boolean) => void;
  editing?: boolean;
};

export function LocationStep({ onComplete, initialRegion, onBusyChange, editing }: LocationStepProps) {
  const fieldId = useId();
  const [selected, setSelected] = useState<LocationDetails | null>(null);
  const [unchanged, setUnchanged] = useState(Boolean(initialRegion));
  const [checking, setChecking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const router = useRouter();

  useEffect(() => {
    onBusyChange(checking);
    return () => onBusyChange(false);
  }, [checking, onBusyChange]);

  async function handleContinue() {
    if (checking) return;
    if (unchanged && initialRegion) return onComplete(initialRegion);
    if (!selected) return;

    setChecking(true);
    setError(null);
    const { city, postal_code, state = "" } = selected;
    try {
      const response = await fetch("/api/region/check", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ city, postal_code, federal_state: state, country: "DE" }),
      });
      if (!response.ok) throw new Error();
      const data = await response.json();
      if (data.status === "live" && data.region?.id) {
        onComplete({ city, marketId: data.region.id });
      } else if (data.status === "not_live" || data.status === "unknown") {
        const params = new URLSearchParams({ city, state, country: "DE" });
        if (postal_code) params.set("zip", postal_code);
        router.push(`/onboarding/waitlist?${params}`);
      } else {
        throw new Error();
      }
    } catch {
      setError("Wir konnten die Verfügbarkeit gerade nicht prüfen. Bitte versuche es noch einmal.");
      setChecking(false);
    }
  }

  return <>
    <OnboardingHeading title={editing ? "Ort ändern" : "Wo wohnst du?"}
      subtitle="Prüfe, ob JobBridge in deinem Ort verfügbar ist." />
    <form className="onboarding-details-form" onSubmit={event => { event.preventDefault(); void handleContinue(); }}>
      <fieldset className="onboarding-field" disabled={checking} aria-busy={checking}>
        <label htmlFor={fieldId}>Ort oder Postleitzahl</label>
        <LocationAutocomplete inputId={fieldId} cityOnly onboarding
          defaultValue={initialRegion?.city} placeholder="Zum Beispiel Rheinbach"
          onInputChange={() => { setUnchanged(false); setSelected(null); setError(null); }}
          onSelect={location => { setSelected(location); setError(null); }} />
      </fieldset>
      {error && <p className="onboarding-location-error" role="alert">{error}</p>}
      <button type="submit" className="onboarding-primary" disabled={(!selected && !unchanged) || checking}>
        {checking ? <><Loader2 size={19} className="animate-spin" aria-hidden="true" />Wird geprüft …</>
          : <>{unchanged ? "Weiter" : "Verfügbarkeit prüfen"} <ArrowRight size={19} aria-hidden="true" /></>}
      </button>
    </form>
  </>;
}
