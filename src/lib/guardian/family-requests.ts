import { z } from "zod";
import { isSubject, subjects, type Subject } from "@/lib/experts";

const subject = z.custom<Subject>(isSubject);
const amount = z.number().int().min(50).max(100000);
const year = z.number().int().min(1).max(13);
const date = z.iso.datetime({ offset: true });
export const familyItem = z.object({
    id: z.uuid(), subject, year, cents: amount,
    status: z.enum(["pending", "approved", "declined", "cancelled", "revoked", "expired"]),
    created: date, expires: date, decided: date.nullable(), resend: z.boolean(),
}).strict();
export const familyOperation = z.discriminatedUnion("action", [
    z.object({ action: z.literal("list") }).strict(),
    z.object({ action: z.literal("create"), subject, year, cents: amount }).strict(),
    z.object({ action: z.enum(["cancel", "approve", "decline", "revoke", "resend"]), id: z.uuid() }).strict(),
]);
export type FamilyOperation = z.infer<typeof familyOperation>;
export type FamilyItem = z.infer<typeof familyItem>;
export type FamilyResult = { items: FamilyItem[]; notice?: string } | { error: string };
export const requestLabels = {
    pending: "Offen", approved: "Erlaubt", declined: "Abgelehnt",
    cancelled: "Zurückgezogen", revoked: "Widerrufen", expired: "Abgelaufen",
};
export function familyBudget(raw: string) {
    const parts = /^(\d{1,4})(?:[,.](\d{1,2}))?$/.exec(raw.trim());
    if (!parts) return null;
    const value = Number(parts[1]) * 100 + Number((parts[2] || "").padEnd(2, "0"));
    return amount.safeParse(value).success ? value : null;
}
export function familyPrice(cents: number) {
    return (cents / 100).toLocaleString("de-DE", {
        style: "currency", currency: "EUR", minimumFractionDigits: cents % 100 ? 2 : 0,
    });
}
export function familyTime(value: string) {
    return new Date(value).toLocaleString("de-DE", {
        day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "Europe/Berlin",
    });
}
export function familySubject(item: Pick<FamilyItem, "subject" | "year">) {
    return `${subjects[item.subject]} · Klasse ${item.year}`;
}

export const tutoringBrief = z.object({ subject, level: year, cents: amount }).strict();
export type TutoringBrief = z.infer<typeof tutoringBrief>;

export function tutoringOfferHref(id: string, provider: boolean) {
    const offer = `/app-home/offers/new?familyRequest=${encodeURIComponent(id)}`;
    return provider ? offer : `/onboarding?purpose=provider&redirectTo=${encodeURIComponent(offer)}`;
}
