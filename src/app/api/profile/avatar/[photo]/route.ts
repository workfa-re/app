import { z } from "zod";
import { supabaseServer } from "@/lib/supabaseServer";

export async function GET(_request: Request, { params }: { params: Promise<{ photo: string }> }) {
    const { photo } = await params;
    const id = photo.endsWith(".jpg") && photo.slice(0, -4);
    if (!z.uuid().safeParse(id).success || !id) return new Response(null, { status: 404 });
    const db = await supabaseServer();
    const { data, error } = await db.rpc("read_provider_portrait", { p_photo_id: id });
    if (error) return new Response(null, { status: 503 });
    if (!data) return new Response(null, { status: 404 });
    return new Response(new Uint8Array(Buffer.from(data, "base64")), {
        headers: { "Content-Type": "image/jpeg", "X-Content-Type-Options": "nosniff", "Cache-Control": "public, max-age=300" },
    });
}
