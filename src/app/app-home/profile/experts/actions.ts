"use server";
import sharp from "sharp";
import { available } from "../../../../../ops/web/slots.mjs";
import { revalidatePath } from "next/cache";
import { expertise } from "@/lib/experts.server";
import { isSubject, levels, subjectIds, type Expertise } from "@/lib/experts";

export async function saveExpertise(input: {
    subjects: string[];
    method: "call" | "certificate";
    level: number;
    image?: string;
    proposalAt?: string;
}): Promise<Expertise> {
    if (
        !Array.isArray(input?.subjects) ||
        !levels.includes(input.level) ||
        !input.subjects.length ||
        input.subjects.length > subjectIds.length ||
        !input.subjects.every(isSubject)
    )
        return { error: "invalid" };
    let image: string | undefined;
    if (input.method === "certificate") {
        if (!input.image || input.image.length > 800000 || typeof input.image !== "string")
            return { error: "image" };
        try {
            const source = sharp(Buffer.from(input.image, "base64"), { limitInputPixels: 5_000_000 });
            const meta = await source.metadata();
            if (meta.format !== "jpeg" || (meta.pages ?? 1) !== 1) return { error: "image" };
            const clean = await source
                .rotate()
                .resize({ width: 2000, height: 2000, fit: "inside", withoutEnlargement: true })
                .jpeg({ quality: 84 })
                .toBuffer();
            if (clean.length > 600000) return { error: "image" };
            image = clean.toString("base64");
        } catch {
            return { error: "image" };
        }
    } else {
        if (input.method !== "call") return { error: "invalid" };
        if (typeof input.proposalAt !== "string" || !available(input.proposalAt, Date.now()))
            return { error: "date" };
    }
    const result = await expertise("submit", {
        subjects: input.subjects,
        method: input.method,
        level: input.level,
        proposalAt: input.proposalAt,
        image,
    });
    if (!result.error) revalidatePath("/app-home/profile", "layout");
    return result;
}
export async function withdrawExpertise(id: string): Promise<Expertise> {
    const result = await expertise("withdraw", { id });
    if (!result.error) revalidatePath("/app-home/profile", "layout");
    return result;
}
export async function changeInterview(
    action: "confirm" | "propose" | "reschedule" | "cancel_meeting",
    request: { id: string; meetingId?: string | null; proposalAt?: string },
): Promise<Expertise> {
    if (!["confirm", "propose", "reschedule", "cancel_meeting"].includes(action)) return { error: "invalid" };
    const result = await expertise(action, request);
    if (!result.error) revalidatePath("/app-home/profile", "layout");
    return result;
}
export async function replyToReview(
    id: string,
    question: string | null,
    message: string,
): Promise<Expertise> {
    if (typeof message !== "string" || !message.trim() || message.length > 400) return { error: "invalid" };
    const result = await expertise("reply", { id, question, message: message.trim() });
    if (!result.error) revalidatePath("/app-home/profile", "layout");
    return result;
}
