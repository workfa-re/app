// Match only the meeting screen. Authorization is checked when joining.
export const dynamic = "force-static";

export function GET() {
    return Response.json({
        applinks: {
            details: [{
                appIDs: ["FNMV4445HQ.me.rezan.jobbridge"],
                components: [{ "/": "/app-home/meeting/*" }],
            }],
        },
    });
}
