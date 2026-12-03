import { z } from "zod";
import { supabaseServer } from "@/lib/supabaseServer";

export async function GET(_request: Request, { params }: { params: Promise<{ photo: string }> }) {
    const { photo } = await params;
    if (!z.uuid().safeParse(photo).success) return new Response(null, { status: 404 });
    const db = await supabaseServer();
    const { data, error } = await db.rpc("read_job_photo", { p_photo: photo });
    const headers = { "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff" };
    if (error || !data) return new Response(null, { status: error && error.code !== "42501" ? 503 : 404, headers });
    return new Response(new Uint8Array(Buffer.from(data, "base64")), { headers: { ...headers, "Content-Type": "image/jpeg" } });
}
