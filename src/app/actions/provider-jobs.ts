"use server";

import { z } from "zod";
import { getAppHomeContext } from "@/lib/app-shell";
import { supabaseServer } from "@/lib/supabaseServer";

const pageSize = 10;
const uuid = z.uuid();

export async function getProviderJobs(providerId: string, offset = 0) {
    if (!uuid.safeParse(providerId).success || !Number.isSafeInteger(offset) || offset < 0) {
        throw new Error("Ungültiges Profil.");
    }
    const { profile } = await getAppHomeContext();
    const ownsOffers = profile.id === providerId;
    if (!ownsOffers && profile.account_type !== "job_seeker") return { jobs: [], hasMore: false };
    const db = await supabaseServer();
    let query = db.from("jobs")
        .select("id,title,wage_hourly,payment_type,public_location_label,applied:applications!applications_job_id_fkey()")
        .eq("posted_by", providerId).eq("status", "open").is("completed_at", null)
        .or(`expires_at.is.null,expires_at.gt.${new Date().toISOString()}`);
    if (!ownsOffers) {
        query = query.eq("applied.user_id", profile.id).is("applied", null);
        query = profile.market_id
            ? query.or(`market_id.eq.${profile.market_id},reach.eq.extended`)
            : query.eq("reach", "extended");
    }
    const { data, error } = await query.order("created_at", { ascending: false })
        .order("id", { ascending: false }).range(offset, offset + pageSize);
    if (error) throw new Error("Angebote konnten nicht geladen werden.");
    return {
        hasMore: data.length > pageSize,
        jobs: data.slice(0, pageSize).map(job => ({
            id: job.id, title: job.title, wage: job.wage_hourly, fixed: job.payment_type === "fixed",
            location: job.public_location_label,
            href: ownsOffers ? `/app-home/offers/${job.id}` : `/app-home/jobs?job=${job.id}`,
        })),
    };
}
