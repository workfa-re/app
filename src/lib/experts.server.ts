import "server-only";
import { supabaseServer } from "@/lib/supabaseServer";
import type { Expertise } from "@/lib/experts";
import type { Json } from "@/lib/types/supabase";

export async function expertise(
    action:
        | "list"
        | "reply"
        | "submit"
        | "withdraw"
        | "confirm"
        | "propose"
        | "reschedule"
        | "cancel_meeting" = "list",
    payload: Json = {},
): Promise<Expertise> {
    const client = await supabaseServer();
    const { data, error } = await client.rpc("my_expertise", { p_action: action, p_data: payload });
    if (error || !data || typeof data !== "object" || Array.isArray(data)) return { error: "unavailable" };
    return data as unknown as Expertise;
}
