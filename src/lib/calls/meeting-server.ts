import "server-only";
import { createHmac } from "node:crypto";
import { AccessToken, RoomServiceClient, ParticipantInfo_State } from "livekit-server-sdk";
import { getSupabaseAdminClient } from "@/lib/supabase/admin";

export function meetingConfig() {
    const url = process.env.JOBBRIDGE_LIVEKIT_URL;
    const key = process.env.JOBBRIDGE_LIVEKIT_API_KEY;
    const secret = process.env.JOBBRIDGE_LIVEKIT_API_SECRET;
    if (!url || !url.startsWith("wss://") || !key || !secret) return null;
    const api = process.env.JOBBRIDGE_LIVEKIT_API_URL || url.replace(/^wss:/, "https:");
    return { url, key, secret, rooms: new RoomServiceClient(api, key, secret, { requestTimeout: 5 }) };
}

export type MeetingInfo = { expert?: boolean; subject?: string; meetingId: string; generation: string; requireOccupant: boolean; canManage: boolean; canInvite: boolean; expiresAt: string; name: string;
    members: {id: string; name: string; removable: boolean}[] };

async function roomHasPeople(config: NonNullable<ReturnType<typeof meetingConfig>>, room: string) {
    try { return (await config.rooms.listParticipants(room)).length > 0; }
    catch (error) {
        const response = error as { code?: string; status?: number };
        if (response.code === "not_found" || response.status === 404) return false;
        throw error;
    }
}

export class FinishedCall extends Error {}

export async function meetingToken(config: NonNullable<ReturnType<typeof meetingConfig>>, info: MeetingInfo, actor: string, device: string) {
    const room = "jobbridge-" + info.generation;
    if (info.requireOccupant && !(await roomHasPeople(config, room))) throw new FinishedCall();
    await config.rooms.createRoom({ name: room, maxParticipants: info.expert ? 2 : 24, emptyTimeout: 90, departureTimeout: 20 });
    const identity = createHmac("sha256", config.secret).update([info.meetingId, actor, info.expert ? "interview" : device].join("/")).digest("base64url");
    const token = new AccessToken(config.key, config.secret, { identity: "jb-" + identity, name: info.name, ttl: "45s" });
    token.addGrant({ room, roomJoin: true, canPublish: true, canPublishData: false, canSubscribe: true });
    return { serverUrl: config.url, token: await token.toJwt() };
}

// Expert rooms have exactly two possible identities, one per account across all devices.
export async function sweepInterviews(config: NonNullable<ReturnType<typeof meetingConfig>>) {
    const db = getSupabaseAdminClient();
    const { data } = await db.rpc("expert_dispatch", { p_action: "rooms" });
    if (!Array.isArray(data)) return;
    for (const candidate of data) {
        const { id, generation, expired } = candidate as { id: string; generation: string; expired: boolean };
        const room = "jobbridge-" + generation;
        try {
            if (expired) await config.rooms.deleteRoom(room);
            else if ((await config.rooms.listParticipants(room)).filter(p => p.state === ParticipantInfo_State.ACTIVE).length !== 2) continue;
        } catch (reason) {
            const error = reason as { code?: string; status?: number };
            if (!expired || (error.code !== "not_found" && error.status !== 404)) continue;
        }
        await db.rpc("expert_dispatch", { p_action: expired ? "swept" : "met", p_id: id, p_lease: generation });
    }
}
let sweeping = false;
export async function sweepMeetings() {
    const config = meetingConfig();
    if (!config || sweeping) return;
    sweeping = true;
    try {
        const db = getSupabaseAdminClient();
        await sweepInterviews(config).catch(() => {});
        const candidates = await db.rpc("chat_shared_finished_rooms", {});
        for (const { generation } of candidates.data ?? []) {
            if (!(await roomHasPeople(config, "jobbridge-" + generation))) {
                await db.rpc("chat_shared_finished_rooms", { p_empty: generation });
            }
        }
        const { data, error } = await db.rpc("chat_meeting_sweep", {});
        if (error) return;
        for (const { generation } of data ?? []) {
            try { await config.rooms.deleteRoom("jobbridge-" + generation); }
            catch (reason) {
                const code = (reason as { code?: string; status?: number });
                if (code.code !== "not_found" && code.status !== 404) continue;
            }
            await db.rpc("chat_meeting_sweep", { p_finished: generation });
        }
    } finally { sweeping = false; }
}

let timer: ReturnType<typeof setInterval> | undefined;
export function startMeetingSweep() {
    if (timer || !meetingConfig()) return;
    const sweep = () => { void sweepMeetings().catch(() => {}); };
    sweep();
    timer = setInterval(sweep, 15000);
    timer.unref();
}
