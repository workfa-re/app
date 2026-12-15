import "server-only";
import { z } from "zod";
import { appReturnOrigin } from "@/lib/app-return-origin.server";
import { PaymentFlowError } from "@/lib/payments/runtime.server";
import { getSupabaseAdminClient } from "@/lib/supabase/admin";
import { supabaseServer } from "@/lib/supabaseServer";

const emailSchema = z.string().trim().email().max(254);

// Both account surfaces must check the same family bindings before asking Auth
// for confirmation. Never write an unconfirmed address into the profile.
export async function requestAccountEmailChange(
    input: unknown, expectedOwnerId: string, currentEmail: string, origin: string,
    next: "/app-home/profile" | "/app-home/settings/payments",
) {
    const email = emailSchema.safeParse(input);
    if (!email.success) throw new PaymentFlowError("invalid_email", 400);
    if (currentEmail.toLowerCase() === email.data.toLowerCase()) return { ownerId: expectedOwnerId, status: "unchanged" as const };
    const client = await supabaseServer();
    const before = await client.auth.getUser();
    if (before.error || before.data.user?.id !== expectedOwnerId || !before.data.user.email_confirmed_at
        || before.data.user.email?.toLowerCase() !== currentEmail.toLowerCase()) throw new PaymentFlowError("authentication_required", 401);
    if (before.data.user.new_email?.toLowerCase() === email.data.toLowerCase() && before.data.user.email_change_sent_at) {
        return { ownerId: expectedOwnerId, status: "pending" as const };
    }
    const database = getSupabaseAdminClient() as unknown as { rpc(name: string, args: Record<string, unknown>): PromiseLike<{ data: unknown; error: { message?: string } | null }> };
    const permission = await database.rpc("pay_assert_account_email_change", { p_user_id: expectedOwnerId });
    if (permission.error || !permission.data || typeof permission.data !== "object" || !("allowed" in permission.data) || permission.data.allowed !== true) {
        throw new PaymentFlowError(permission.error?.message?.includes("RECIPIENT_GUARDIAN_EMAIL_CHANGE_REQUIRES_REVIEW")
            ? "account_email_family_review_required" : "email_change_unavailable", 409);
    }
    const redirect = new URL("/auth/callback", await appReturnOrigin(origin));
    redirect.searchParams.set("next", next);
    const changed = await client.auth.updateUser({ email: email.data }, { emailRedirectTo: redirect.toString() });
    if (changed.error) throw new PaymentFlowError(changed.error.status === 429 ? "email_change_rate_limited" : "email_change_unavailable", changed.error.status === 429 ? 429 : 409);
    const after = await client.auth.getUser();
    if (after.error || after.data.user?.id !== expectedOwnerId) throw new PaymentFlowError("email_change_unconfirmed", 409);
    const confirmed = after.data.user.email?.toLowerCase() === email.data.toLowerCase() && !!after.data.user.email_confirmed_at;
    return { ownerId: expectedOwnerId, status: confirmed ? "changed" as const : "pending" as const };
}
