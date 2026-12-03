import sharp from "sharp";

export async function normalizeJobPhotos(values: FormDataEntryValue[]) {
    if (values.length > 3) throw Error("Du kannst bis zu drei Fotos hinzufügen.");
    const photos: string[] = [];
    for (const value of values) {
        if (typeof value !== "string" || value.length > 244_000 || !/^[A-Za-z0-9+/]+={0,2}$/.test(value)) throw Error("Ungültiges Foto.");
        const image = sharp(Buffer.from(value, "base64"), { limitInputPixels: 4_000_000 });
        const meta = await image.metadata();
        if (meta.format !== "jpeg" || (meta.pages ?? 1) !== 1) throw Error("Ungültiges Foto.");
        const bytes = await image.rotate().resize({ width: 1400, height: 1400, fit: "inside", withoutEnlargement: true }).jpeg({ quality: 75 }).toBuffer();
        if (bytes.length > 196608) throw Error("Das Foto ist zu groß.");
        photos.push(bytes.toString("base64"));
    }
    return photos;
}
