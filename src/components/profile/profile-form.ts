import type { Profile } from "@/lib/types";
import { profileTags } from "./public-profile";
import { hasCompleteProviderAddress } from "@/lib/provider-address";

export type ProfileDraft = {
    bio: string;
    skills: string;
    interests: string;
    availabilityNote?: string;
    city: string;
    zip: string;
    street: string;
    houseNumber: string;
    lat: number | null;
    lng: number | null;
};

export function createProfileDraft(profile: Profile): ProfileDraft {
    return {
        bio: profile.bio?.trim() ?? "",
        skills: profile.skills?.trim() ?? "",
        interests: profile.interests?.trim() ?? "",
        ...(profile.account_type === "job_provider" && { availabilityNote: profile.availability_note?.trim() ?? "" }),
        city: profile.city ?? "",
        zip: profile.zip ?? "",
        street: profile.street ?? "",
        houseNumber: profile.house_number ?? "",
        lat: profile.lat != null && Number.isFinite(Number(profile.lat)) ? Number(profile.lat) : null,
        lng: profile.lng != null && Number.isFinite(Number(profile.lng)) ? Number(profile.lng) : null,
    };
}

export type ProfileSection = "public" | "availability" | "location";
const nullable = (value: string) => value.trim() || null;

// Address changes for providers go through request_provider_verification only.
export function buildProfileUpdate(draft: ProfileDraft, isProvider: boolean, section: ProfileSection) {
    switch (section) {
        case "availability":
            return isProvider && draft.availabilityNote !== undefined ? { availability_note: nullable(draft.availabilityNote) } : {};
        case "public":
            return isProvider ? { bio: nullable(draft.bio) } : {
                bio: nullable(draft.bio),
                skills: nullable(profileTags(draft.skills).join(", ")),
                interests: nullable(profileTags(draft.interests).join(", ")),
            };
        case "location":
            if (isProvider) return {};
            return {
                city: nullable(draft.city), zip: nullable(draft.zip), street: nullable(draft.street),
                house_number: nullable(draft.houseNumber), lat: draft.lat, lng: draft.lng,
            };
    }
}

export function providerAddress(draft: ProfileDraft) {
    const { street, houseNumber, city, zip, lat, lng } = draft;
    if (lat == null || lng == null || !hasCompleteProviderAddress({ street, house_number: houseNumber, city, zip, lat, lng })) return null;
    return {
        p_street: street.trim(), p_house_number: houseNumber.trim(), p_city: city.trim(),
        p_zip: zip.trim(), p_lat: lat, p_lng: lng,
    };
}

// Compare the normalized values that would be persisted, not raw keystrokes.
export function sectionChanged(section: ProfileSection, draft: ProfileDraft, saved: ProfileDraft, provider: boolean) {
    if (provider && section === "location") {
        return JSON.stringify(providerAddress(draft)) !== JSON.stringify(providerAddress(saved));
    }
    return JSON.stringify(buildProfileUpdate(draft, provider, section)) !== JSON.stringify(buildProfileUpdate(saved, provider, section));
}
