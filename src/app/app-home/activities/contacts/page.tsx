import { getAppHomeContext } from "@/lib/app-shell";
import { AppRouteReady } from "@/components/layout/AppNavigationProvider";
import { ContactsWorkspace } from "@/components/activity/ContactsWorkspace";

export default async function ContactsPage() {
    const { sessionUserId } = await getAppHomeContext();
    return <><AppRouteReady href="/app-home/activities/contacts" /><ContactsWorkspace userId={sessionUserId}/></>;
}
