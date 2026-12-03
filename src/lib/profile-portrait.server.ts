import sharp from "sharp";

const maxSourceBytes = 5 * 1024 * 1024;
const supported = new Set(["jpeg", "png", "webp"]);

export async function preparePortrait(file: File) {
    if (!file.size || file.size > maxSourceBytes) throw new Error("Bitte wähle ein Bild mit höchstens 5 MB.");
    const source = sharp(Buffer.from(await file.arrayBuffer()), { limitInputPixels: 36_000_000 });
    const metadata = await source.metadata();
    if (!supported.has(metadata.format) || (metadata.pages ?? 1) > 1) {
        throw new Error("Bitte wähle ein Foto als JPG, PNG oder WebP.");
    }
    // Normalize orientation and strip location metadata before publication.
    const jpeg = await source.rotate().resize(448, 448, { fit: "cover" }).jpeg({ quality: 81 }).toBuffer();
    if (jpeg.length > 196608) throw new Error("Das Foto konnte nicht verkleinert werden.");
    return jpeg;
}
