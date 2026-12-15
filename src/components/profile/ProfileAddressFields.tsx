"use client";

import { useState } from "react";
import { LocationAutocomplete, type LocationDetails } from "@/components/ui/LocationAutocomplete";
import { YouthStreet } from "@/components/onboarding/YouthStreet";
import type { ProfileDraft } from "./profile-form";
import styles from "./ProfileEditForm.module.css";

type Props = {
    saved: ProfileDraft;
    draft: ProfileDraft;
    provider: boolean;
    verified: boolean;
    onChange: (address: Partial<ProfileDraft>) => void;
};

export function ProfileAddressFields({ saved, draft, provider, verified, onChange }: Props) {
    const [search, setSearch] = useState(provider || !/^(rheinbach|bonn)$/i.test(saved.city.trim()));
    const [needNumber, setNeedNumber] = useState(false);
    const [incomplete, setIncomplete] = useState(false);

    function choose(place: LocationDetails) {
        const { address_line1: street, city, lat, lng } = place;
        const zip = place.postcode || place.postal_code;
        if (!street || !city || !Number.isFinite(lat) || !Number.isFinite(lng) || (provider && !/^\d{5}$/.test(zip))) {
            setNeedNumber(false);
            setIncomplete(true);
            onChange({ street: "", city: "", zip: "", houseNumber: "", lat: null, lng: null });
            return;
        }
        setIncomplete(false);
        setNeedNumber(provider && !place.house_number);
        onChange({ street, city, zip, lat, lng, houseNumber: provider ? place.house_number ?? "" : "" });
    }

    if (!search) return <div className={styles.street}>
        <YouthStreet city={saved.city} initial={saved.street} onStreetChange={(value, match) => {
            const original = (match?.[0] ?? value).trim() === saved.street;
            onChange({
                street: match?.[0] ?? value, houseNumber: original ? saved.houseNumber : "",
                zip: saved.city.trim().toLowerCase() === "rheinbach" ? "53359" : original ? saved.zip : "",
                lat: original ? saved.lat : match?.[1] ?? null, lng: original ? saved.lng : match?.[2] ?? null,
            });
        }} />
        <button type="button" className={styles.textButton} onClick={() => {
            onChange({ street: "", city: "", zip: "", houseNumber: "", lat: null, lng: null });
            setSearch(true);
        }}>Anderer Ort</button>
    </div>;

    return <div className={styles.fields}>
        <div className={styles.search}>
            <label htmlFor="profile-location-search">{provider ? "Neue Adresse suchen" : "Straße und Ort suchen"}</label>
            <LocationAutocomplete inputId="profile-location-search" onboarding
                placeholder={provider ? "Straße, Hausnummer und Ort" : "Straße und Ort, ohne Hausnummer"}
                onSelect={choose} onInputChange={() => {
                    setNeedNumber(false);
                    setIncomplete(false);
                    onChange({ street: "", city: "", zip: "", houseNumber: "", lat: null, lng: null });
                }} />
        </div>
        {incomplete && <p className={styles.error} role="alert">Wähle einen Vorschlag mit Straße und Ort.</p>}
        {needNumber && <div className={styles.numberLine}>
            <label htmlFor="houseNumber">Hausnummer</label>
            <input id="houseNumber" autoComplete="address-line2" className={styles.input} required
                value={draft.houseNumber} onChange={event => onChange({ houseNumber: event.target.value })} maxLength={24} />
        </div>}
        <p className={styles.hint}>{provider && verified
            ? "Mit dem Speichern wird die neue Adresse zur Prüfung eingereicht."
            : "Im öffentlichen Profil erscheint nur dein Ort."}</p>
    </div>;
}
