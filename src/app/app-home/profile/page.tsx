import { expertise } from "@/lib/experts.server";
import { requireCompleteProfile } from "@/lib/auth";
import { ProfileEditForm } from "@/components/profile/ProfileEditForm";
import { getGuardians, getWards } from "@/app/actions/guardian";
import { getGuardianApplicationAccess } from "@/lib/guardian/access-state.server";

export const metadata = { title: "Mein Profil" };

export default async function ProfilePage() {
    const { profile, session, systemRoles } = await requireCompleteProfile();
    const [guardianResult, wardsResult, guardianAccess, expertData] = await Promise.all([
        getGuardians(),
        getWards(),
        getGuardianApplicationAccess(),
        profile.account_type === "job_seeker" ? expertise() : null,
    ]);

    const lastSignInAt = session.user.last_sign_in_at;

    return (
        <ProfileEditForm
            key={profile.id}
            profile={{ ...profile, email: session.user.email ?? profile.email }}
            pendingEmail={session.user.email_change_sent_at ? session.user.new_email : undefined}
            expertData={expertData}
            isStaff={systemRoles.length > 0}
            guardians={guardianResult.guardians ?? []}
            guardianAccess={guardianAccess}
            wards={wardsResult.wards ?? []}
            guardianLoadError={guardianResult.error ?? null}
            wardsLoadError={wardsResult.error ?? null}
            emailConfirmed={Boolean(session.user.email_confirmed_at)}
            lastLogin={lastSignInAt ? { created_at: lastSignInAt } : null}
        />
    );
}
