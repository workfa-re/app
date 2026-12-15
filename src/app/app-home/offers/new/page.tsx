import { getAppHomeAccess, getAppHomeContext, getMarketSummary } from "@/lib/app-shell";
import { redirect } from "next/navigation";
import { CreateJobForm } from "@/components/jobs/CreateJobForm";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import styles from "@/components/jobs/JobForm.module.css";
import { getSupabaseAdminClient } from "@/lib/supabase/admin";
import { familyPrice, tutoringBrief, type TutoringBrief } from "@/lib/guardian/family-requests";
import { subjects } from "@/lib/experts";
import { z } from "zod";
import { getPaymentSettingsSnapshot } from "@/lib/payments/repository.server";

type DefaultLocation = {
    id: string;
    public_label: string | null;
    address_line1: string | null;
    postal_code: string | null;
    city: string | null;
};

export const metadata = { title: "Job anbieten" };

export default async function NewOfferPage({ searchParams }: {
    searchParams: Promise<{ familyRequest?: string | string[] }>;
}) {
    const context = await getAppHomeContext();
    const { profile, effectiveView } = context;

    // Server-side guard to avoid "kurz sichtbar, dann weg" client redirects.
    if (effectiveView.viewRole !== "job_provider") {
        redirect("/app-home/jobs");
    }

    // A complete address enables job preparation; identity stays separate.
    const access = await getAppHomeAccess(context);
    if (!access.canCreateJobs) {
        redirect("/app-home/profile?focus=provider-verification&from=create-job");
    }

    const { familyRequest } = await searchParams;
    let brief: TutoringBrief | null = null;
    if (familyRequest !== undefined) {
        const id = z.uuid().safeParse(familyRequest);
        if (!id.success) redirect("/guardian/access");
        const result = await getSupabaseAdminClient().rpc("guardian_family_requests", {
            p_actor: profile.id, p_link: null, p_action: "prepare", p_input: { id: id.data },
        });
        const parsed = tutoringBrief.safeParse(result.data);
        if (result.error || !parsed.success) redirect("/guardian/access");
        brief = parsed.data;
    }

    const profileStreet = profile.street?.trim();
    const profileCity = profile.city?.trim();
    const profilePostalCode = profile.zip?.trim();
    const profileAddressLine = [profileStreet, profile.house_number?.trim()].filter(Boolean).join(" ");
    const defaultLocation: DefaultLocation | null = profileStreet && profileCity && profilePostalCode
        ? {
            id: "profile-default",
            public_label: "Privatadresse",
            address_line1: profileAddressLine,
            postal_code: profilePostalCode,
            city: profileCity,
        }
        : null;

    const [region, payment] = await Promise.all([
        getMarketSummary(profile.market_id),
        getPaymentSettingsSnapshot(profile.id),
    ]);
    const marketName = region?.display_name || "deiner Stadt";

    return (
        <div className={styles.page}>
            <div className={styles.header}>
                <div>
                    <h1>Neuen Job erstellen</h1>
                    {brief ? <p>Nachhilfe für {subjects[brief.subject]}, Klasse {brief.level}. Euer Limit liegt bei {familyPrice(brief.cents)} für 60 Minuten. Bitte prüfe alle Kosten und lass persönliche Angaben zum Kind weg.</p>
                        : <p>Suche nach Unterstützung in {marketName}.</p>}
                </div>
                <Link href={brief ? "/guardian/access" : "/app-home/offers"} className={`app-glass-control ${styles.back}`}>
                    <ArrowLeft size={16} aria-hidden="true" />Zurück
                </Link>
            </div>

            <div className={styles.panel}>
                <CreateJobForm key={String(familyRequest ?? profile.id)} ownerId={profile.id}
                    familyLimitCents={brief?.cents}
                    tutoring={brief ? { subject: brief.subject, level: String(brief.level) } : undefined} defaultLocation={defaultLocation} marketName={marketName}
                    paymentRequired={payment.featureEnabled && !payment.buyerReady} />
            </div>
        </div>
    );
}
