import { getAppHomeContext } from "@/lib/app-shell";
import { AppRouteReady } from "@/components/layout/AppNavigationProvider";
import { supabaseServer } from "@/lib/supabaseServer";
import { isDirectThreadId } from "@/components/notifications/notificationRouting";
import { ContactsWorkspace, type OpenThread } from "@/components/activity/ContactsWorkspace";

type Query = Promise<{ thread?: string | string[] }>;

export const metadata = { title: "Kontakte" };

export default async function ContactsPage({ searchParams }: { searchParams: Query }) {
    const [{ sessionUserId }, { thread }] = await Promise.all([getAppHomeContext(), searchParams]);
    let selected: OpenThread | null = null;
    if (isDirectThreadId(thread)) {
        const db = await supabaseServer();
        const { data } = await db.rpc("chat_direct_profile", { p_thread: thread });
        const person = data?.[0];
        if (person) selected = { id: thread, name: person.company_name || person.full_name || "Kontakt", person: person.profile_id };
    }

    return <><AppRouteReady href="/app-home/activities/contacts" /><ContactsWorkspace
        key={sessionUserId} userId={sessionUserId} selected={selected} unavailable={Boolean(thread) && !selected}
    /></>;
}
