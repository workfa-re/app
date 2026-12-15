export type Street = [name: string, latitude: number, longitude: number];

// One city per chunk. Only public, coarse street centres are loaded. The
// search string never leaves the device before final profile submission.
export async function streetDirectory(city: string) {
    switch (city.trim().toLowerCase()) {
        case "rheinbach": return { zip: "53359", rows: (await import("../../public/data/streets/Rheinbach.json")).default as Street[] };
        case "bonn": return { zip: null, rows: (await import("../../public/data/streets/Bonn.json")).default as Street[] };
        default: return null;
    }
}
export function normalizedStreet(value: string) {
    return value.trim().toLowerCase().replace(/ä/g, "ae").replace(/ö/g, "oe").replace(/ü/g, "ue")
        .replace(/ß/g, "ss").replace(/str\.?$/, "strasse").replace(/[\s.-]/g, "");
}

export function matchStreet(rows: Street[], value: string) {
    const key = normalizedStreet(value);
    return rows.find(([name]) => name === value) ?? rows.find(([name]) => normalizedStreet(name) === key);
}

export async function youthLocation(city: string, street: string) {
    if (typeof street !== "string" || street.length > 120 || !street.trim()) return null;
    const directory = await streetDirectory(city);
    const match = directory && matchStreet(directory.rows, street);
    if (!match) return null;
    return { p_street: match[0], p_zip: directory.zip, p_lat: match[1], p_lng: match[2] };
}
