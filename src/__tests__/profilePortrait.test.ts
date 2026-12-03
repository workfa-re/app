import { describe, expect, it } from "vitest";
import sharp from "sharp";
import { preparePortrait } from "@/lib/profile-portrait.server";

describe("Provider portrait processing", () => {
    it("crops a real photograph to a JPEG square and strips metadata", async () => {
        const input = await sharp({ create: { width: 900, height: 600, channels: 3, background: "#124681" } })
            .png().withMetadata({ orientation: 6 }).toBuffer();
        const result = await preparePortrait(new File([new Uint8Array(input)], "portrait.png"));
        const meta = await sharp(result).metadata();
        expect(meta).toMatchObject({ width: 448, height: 448, format: "jpeg" });
        expect(meta.exif).toBeUndefined();
        expect(meta.orientation).toBeUndefined();
    });

    it("rejects spoofed JPEG files and oversized uploads", async () => {
        await expect(preparePortrait(new File(["this is text"], "profile.jpg", { type: "image/jpeg" }))).rejects.toThrow();
        await expect(preparePortrait(new File([new Uint8Array(5 * 1024 * 1024 + 1)], "profile.jpg"))).rejects.toThrow();
    });
});
