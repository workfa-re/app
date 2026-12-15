import { createClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/types/supabase";
import { supabaseServer } from "@/lib/supabaseServer";
import { FinishedCall, meetingConfig, meetingToken, sweepMeetings, type MeetingInfo } from "@/lib/calls/meeting-server";

export const runtime = "nodejs";
const identifier = /^[a-f\d]{8}-[a-f\d]{4}-[a-f\d]{4}-[a-f\d]{4}-[a-f\d]{12}$/i;
const isID = (input: unknown): input is string => typeof input === "string" && identifier.test(input);
const respond = (body: object, status = 200) => Response.json(body, { status, headers: { "Cache-Control": "private, no-store" } });

export async function POST(request: Request) {
    const type = request.headers.get("content-type")?.split(";")[0].trim();
    if (type !== "application/json" || request.headers.get("sec-fetch-site") === "cross-site") {
        return respond({ error: "Ungültige Anfrage." }, 403);
    }
    const input = await request.json().catch(() => null);
    const action = input?.action;
    if (!["create","resolve","join","invite","revoke","close","find","transport"].includes(action) ||
        (["create","find","transport"].includes(action) ? !isID(input?.callId) : !isID(input?.meetingId)) ||
        (["join","transport"].includes(action) && !isID(input.deviceId)) ||
        (["invite","revoke"].includes(action) && !isID(input.contactId))) return respond({ error: "Ungültige Anfrage." }, 400);
    const authorization = request.headers.get("authorization");
    const bearer = authorization?.match(/^Bearer ([^\s]+)$/i)?.[1];
    const db = bearer ? createClient<Database>(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, {
        global: { headers: { Authorization: "Bearer " + bearer } }, auth: { persistSession: false, autoRefreshToken: false }
    }) : await supabaseServer();
    const { data: { user } } = await db.auth.getUser(bearer);
    if (!user) return respond({ error: "Bitte melde dich an." }, 401);
    if (action === "transport") {
        const { data, error } = await db.rpc("chat_rtc_transport", { p_call: input.callId, p_device: input.deviceId });
        if (error || !data) return respond({ error: "Dieser Anruf ist nicht verfügbar." }, 404);
        const info = data as unknown as MeetingInfo & { transport: "room" | "peer" };
        if (info.transport === "peer") return respond({ transport: "peer" });
        return respond({ transport: "room", meetingId: info.meetingId, path: "/app-home/meeting/" + info.meetingId,
            canInvite: info.canInvite, canManage: info.canManage, members: info.members, expiresAt: info.expiresAt });
    }
    const config = meetingConfig();
    if (!config) return respond({ error: "Meetings sind derzeit nicht verfügbar." }, 503);
    const args = { p_action: action as string, ...(isID(input.meetingId) && { p_meeting: input.meetingId }),
        ...(isID(input.contactId) && { p_contact: input.contactId }), ...(isID(input.callId) && { p_call: input.callId }) };
    const regular = await db.rpc("chat_meeting", args);
    const { data, error } = !regular.data && (action === "resolve" || action === "join")
        ? await db.rpc("expert_interview", { p_meeting: input.meetingId })
        : regular;
    if (error || !data) return respond({ error: "Dieses Meeting ist nicht verfügbar." }, 404);
    const info = data as unknown as MeetingInfo;
    if (action === "create") {
        try {
            await config.rooms.createRoom({ name: "jobbridge-" + info.generation, maxParticipants: 24, emptyTimeout: 90, departureTimeout: 20 });
        } catch { return respond({ error: "Der Konferenzdienst ist gerade nicht erreichbar." }, 503); }
    }
    if (action === "join") {
        try {
            const credentials = await meetingToken(config, info, user.id, input.deviceId);
            const { data: fresh, error: lost } = info.expert
                ? await db.rpc("expert_interview", { p_meeting: info.meetingId })
                : await db.rpc("chat_meeting", { p_action: "resolve", p_meeting: info.meetingId });
            if (lost || (fresh as unknown as MeetingInfo)?.generation !== info.generation) {
                return respond({ error: "Der Zugang zum Meeting hat sich geändert." }, 409);
            }
            return respond(credentials);
        } catch (reason) {
            if (reason instanceof FinishedCall) return respond({ error: "Dieser Anruf ist beendet." }, 410);
            return respond({ error: "Der Anrufdienst ist gerade nicht erreichbar." }, 503);
        }
    }
    if (action === "close" || action === "revoke") await sweepMeetings().catch(() => {});
    return respond({ meetingId: info.meetingId, path: "/app-home/meeting/" + info.meetingId,
        ...(info.expert && { expert: true, subject: info.subject }), canManage: info.canManage,
        canInvite: info.canInvite, members: info.members, expiresAt: info.expiresAt });
}
