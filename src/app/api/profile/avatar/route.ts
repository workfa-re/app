import { supabaseServer } from "@/lib/supabaseServer";
import { preparePortrait } from "@/lib/profile-portrait.server";

export async function POST(request: Request) {
    const db = await supabaseServer();
    const { data: { user } } = await db.auth.getUser();
    if (!user) return Response.json({ error: "Bitte melde dich erneut an." }, { status: 401 });
    // Browser form POSTs can cross origins. Restrict changes to same-origin fetches.
    if (request.headers.get("x-jobbridge-profile") !== "portrait") {
        return Response.json({ error: "Ungültige Anfrage." }, { status: 403 });
    }
    if (Number(request.headers.get("content-length")) > 5 * 1024 * 1024 + 16384) {
        return Response.json({ error: "Das Foto darf höchstens 5 MB groß sein." }, { status: 413 });
    }
    const { data: profile } = await db.from("profiles").select("account_type").eq("id", user.id).maybeSingle();
    if (profile?.account_type !== "job_provider") return Response.json({ error: "Anbieterkonto erforderlich." }, { status: 403 });
    const form = await request.formData().catch(() => null);
    const expected = form?.get("previous");
    if (typeof expected !== "string") return Response.json({ error: "Ungültige Anfrage." }, { status: 400 });
    const file = form?.get("photo");
    let jpeg: string | null = null;
    if (file instanceof File) {
        try { jpeg = (await preparePortrait(file)).toString("base64"); }
        catch { return Response.json({ error: "Bitte wähle ein gültiges JPG-, PNG- oder WebP-Foto bis 5 MB." }, { status: 400 }); }
    } else if (form?.get("remove") !== "1") {
        return Response.json({ error: "Bitte wähle ein Profilbild." }, { status: 400 });
    }
    const { data, error } = await db.rpc("set_provider_portrait", { p_expected_url: expected || null, p_jpeg: jpeg });
    if (error?.code === "40001") return Response.json({ error: "Das Profilbild wurde inzwischen geändert. Lade die Seite neu." }, { status: 409 });
    if (error) return Response.json({ error: "Das Profilbild konnte nicht gespeichert werden." }, { status: 500 });
    return Response.json({ url: data });
}
