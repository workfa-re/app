import { redirect } from "next/navigation";
import { requireCompleteProfile } from "@/lib/auth";
import { expertise } from "@/lib/experts.server";
import { ExpertHub } from "@/components/experts/ExpertHub";
import { isSubject, levels } from "@/lib/experts";

export const metadata = { title: "Expertenbereich" };
export default async function Experts({
    searchParams,
}: {
    searchParams: Promise<{ subject?: string; level?: string }>;
}) {
    const { profile } = await requireCompleteProfile();
    if (profile.account_type !== "job_seeker") redirect("/app-home/profile");
    const [{ subject, level }, data] = await Promise.all([searchParams, expertise()]);
    return (
        <ExpertHub
            initial={data}
            subject={isSubject(subject) ? subject : undefined}
            level={levels.includes(Number(level)) ? Number(level) : undefined}
        />
    );
}
