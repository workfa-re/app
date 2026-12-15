import { describe, expect, it } from "vitest";
import type { Profile } from "@/lib/types";
import { buildProfileUpdate, createProfileDraft, providerAddress, sectionChanged } from "@/components/profile/profile-form";

const profile = {
    id: "own-profile", account_type: "job_seeker", full_name: "Alex Beispiel", birthdate: "2010-01-01",
    email: "alex@example.invalid", bio: " Hallo ", interests: " Sport ", skills: " Mathe ",
    availability_note: " Samstags ", city: "Rheinbach", zip: "53359", street: "Beispielstraße",
    house_number: "2", lat: 0, lng: 0,
} as Profile;
const draft = createProfileDraft(profile);

describe("profile editing contract", () => {
    it("keeps valid zero coordinates and normalizes optional copy", () => {
        expect(draft).toMatchObject({ bio: "Hallo", skills: "Mathe", lat: 0, lng: 0 });
    });
    it("only sends the selected section and never sends identity, verification or email", () => {
        expect(buildProfileUpdate(draft, false, "public")).toEqual({bio: "Hallo", skills: "Mathe", interests: "Sport"});
        expect(draft).not.toHaveProperty("availabilityNote");
        expect(buildProfileUpdate({ ...draft, availabilityNote: "Samstags" }, false, "availability")).toEqual({});
        expect(buildProfileUpdate(draft, false, "location")).toEqual({
            city: "Rheinbach", zip: "53359", street: "Beispielstraße", house_number: "2", lat: 0, lng: 0,
        });
    });
    it("keeps a provider's address out of ordinary updates and requires a complete verification request", () => {
        expect(buildProfileUpdate(draft, true, "public")).toEqual({ bio: "Hallo" });
        const providerDraft = createProfileDraft({ ...profile, account_type: "job_provider" });
        expect(buildProfileUpdate(providerDraft, true, "availability")).toEqual({ availability_note: "Samstags" });
        expect(buildProfileUpdate({ ...providerDraft, availabilityNote: " " }, true, "availability")).toEqual({ availability_note: null });
        expect(buildProfileUpdate(draft, true, "location")).toEqual({});
        expect(providerAddress(draft)).toEqual({p_street:"Beispielstraße",p_house_number:"2",p_city:"Rheinbach",p_zip:"53359",p_lat:0,p_lng:0});
        for (const patch of [{houseNumber:" "},{city:""},{street:""},{zip:""},{zip:"abc"},{lat:null},{lat:91},{lng:185},{lng:Number.NaN}]) {
            expect(providerAddress({...draft, ...patch})).toBeNull();
        }
    });
    it("ignores duplicate tags, private edits and whitespace in a public draft", () => {
        expect(sectionChanged("public", { ...draft, skills: "Mathe, Mathe,", bio: "Hallo ", street: "Neu" }, draft, false)).toBe(false);
        expect(sectionChanged("public", { ...draft, interests: "Tanzen" }, draft, false)).toBe(true);
        expect(sectionChanged("public", { ...draft, interests: "Tanzen" }, draft, true)).toBe(false);
    });
    it("stores empty optional fields as null and rejects invalid coordinates", () => {
        const empty = createProfileDraft({ ...profile, bio: " ", lat: Number.NaN, lng: Number.POSITIVE_INFINITY });
        expect(buildProfileUpdate(empty, false, "public")).toMatchObject({ bio: null });
        expect(buildProfileUpdate(empty, false, "location")).toMatchObject({ lat: null, lng: null });
    });
});
