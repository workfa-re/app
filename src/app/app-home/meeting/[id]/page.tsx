import { AppRouteReady } from "@/components/layout/AppNavigationProvider";
import { notFound } from "next/navigation";
import { MeetingRoom } from "@/components/calls/MeetingRoom";

export const metadata = { title: "Meeting · JobBridge", robots: { index: false, follow: false } };

export default async function MeetingPage({ params }: { params: Promise<{id: string}> }) {
    const { id } = await params;
    if (!/^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i.test(id)) notFound();
    return <><AppRouteReady href={"/app-home/meeting/" + id} /><MeetingRoom key={id} id={id} /></>;
}
