import { describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { createElement } from "react";
import { ChatCallEvent, mergeCallEvents, meetingInvitation, type CallEvent } from "@/components/activity/ChatCallHistory";

vi.mock("@/lib/supabaseClient", () => ({ supabaseBrowser: {} }));
vi.mock("@/components/calls/ChatCalls", () => ({ useChatDial: () => vi.fn() }));

const invitation: CallEvent = {
    id: "proposal", created_at: "2026-12-03T08:30:00Z", event_type: "invitation", kind: "audio",
    outgoing: false, state: "pending", starts_at: "2026-12-04T15:00:00Z", duration_seconds: null
};
const missed: CallEvent = {
    ...invitation, id: "missed", created_at: "2026-12-03T10:00:00Z", event_type: "call",
    state: "missed", starts_at: null
};

describe("Anrufe im Chatverlauf", () => {
    it("zeigt die Einladung genau einmal und sortiert sie zwischen echten Nachrichten und Anrufen", () => {
        const messages = [
            { id: "photo", date: "2026-12-03T09:00:00Z" },
            { id: invitation.id, date: invitation.created_at }
        ];
        const rows = mergeCallEvents(messages, [missed, invitation], m => m.id, m => m.date);
        expect(rows.map(row => row.key)).toEqual(["proposal","photo","missed"]);
        expect(rows[0].event).toBe(invitation);
        expect(rows[1].entry).toBe(messages[0]);
    });
    it("unterscheidet verpassten Eingang, erfolglosen Ausgang und beendete Videogespräche", () => {
        const render=(item:CallEvent)=>renderToStaticMarkup(createElement(ChatCallEvent,{
            item, thread:"synthetic", writable:true, observedAt:0, refresh:()=>{}
        }));
        expect(render(missed)).toContain("Verpasst");
        expect(render({...missed,outgoing:true})).toContain("Nicht erreicht");
        const video=render({...missed,state:"completed",kind:"video",duration_seconds:74});
        expect(video).toContain("Videoanruf");
        expect(video).toContain("1:14 Min.");
    });
    it("öffnet ausschließlich die exakte JobBridge-Einladung mit Raum-ID", () => {
        const url="https://app.workfa.re/app-home/meeting/cd83cfad-1790-4b89-9ec8-24eeccfadda4";
        const text="Zum Anruf beitreten\n"+url;
        for (const host of ["my.jobbridge.app", "app.workfa.re", "app.jobbridge.app"]) {
            expect(meetingInvitation(text.replace("app.workfa.re", host))).toBe(url.replace("app.workfa.re", "my.jobbridge.app"));
            expect(meetingInvitation(text.replace("app.workfa.re", host + ".example"))).toBeUndefined();
        }
        for(const candidate of [text+"\n",text+"?token=other",text+"/../other",text.replace("app.workfa.re","app.workfa.re.example"),url]) {
            expect(meetingInvitation(candidate)).toBeUndefined();
        }
    });
});
