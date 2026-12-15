// node scripts/location/build-streets.mjs <city> <overpass.json>
// Source and output licensing in public/data/streets/README.txt.
import { readFileSync, writeFileSync } from "node:fs";
import assert from "node:assert/strict";
const [, , city, file] = process.argv;
assert.match(city, /^[\p{L} -]+$/u);
const source = JSON.parse(readFileSync(file, "utf8"));
assert(!source.remark);
const streets = new Map();
for (const { tags, center } of source.elements) {
  const name = tags?.name?.trim();
  if (!name || !center || name.length > 120 || /\d[a-z]?$/iu.test(name)) continue;
  if (!streets.has(name)) streets.set(name, []);
  streets.get(name).push(center);
}
assert(streets.size > 0);
// Representative point on one road segment, rounded to ~100m. Never a house.
const median = values => values.sort((a, b) => a - b)[Math.floor(values.length / 2)];
const rows = [...streets].sort(([a],[b]) => a.localeCompare(b,"de")).map(([name, points]) => {
  const lat = median(points.map(p => p.lat)), lon = median(points.map(p => p.lon));
  const dist = p => (p.lat - lat)**2 + (0.635 * (p.lon - lon))**2;
  const point = points.reduce((a,b) => dist(a) <= dist(b) ? a : b);
  return [name, Number(point.lat.toFixed(3)), Number(point.lon.toFixed(3))];
});
writeFileSync(`public/data/streets/${city}.json`, JSON.stringify(rows) + "\n");
console.log(city, rows.length, source.osm3s.timestamp_osm_base);
