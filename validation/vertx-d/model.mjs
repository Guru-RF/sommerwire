/* Sommerwire — by ON9PK Koen Van den Heuvel. Upstream material: Unlicense. Original RF.Guru fork contributions: Apache-2.0. See repository LICENSE for scope and earlier grants. */
/* RF.Guru VertX D, 20–10 m: the source model (README.md here). geometry.json holds the design parameters; this file turns
 * them into wires, exactly as the preset VERTX_D in index.html stores them (x1, y1, z1, x2, y2, z2 in m, radius in mm,
 * segments, -1 automatic). Kept from VertX C: the 35 mm tube with its 22 segments from the clamp and its foot, the five
 * clamp arms to the four element holes 108.2 mm from the tube axis and to the top of the feed lead, the feed lead with
 * the source at its plate end (w8b), and the 64 radials with the hub link (index.html VERTX_RADIALS). New: the tube
 * height and the four element wires, each from its own hole:
 *   w9  17 m, 0° hole (+x), straight up          w10 15 m, 180° hole (−x, C's 15 m hole), straight up
 *   w11 12 m, 90° hole (+y), up and out to +y    w12 10 m, 270° hole (−y, C's 10 m hole and direction), up and out to −y
 * Lengths are from the hole to the tip; the tip offset of a sloped wire is horizontal, straight out from the tube axis.
 * Coordinates are rounded to 1 µm (six decimals), as the preset stores them.
 *   node validation/vertx-d/model.mjs          prints the rows of the four elements and the tube for index.html */
import fs from 'node:fs';

export const CLAMP_Z = 0.35, HOLE_R = 0.1082, FEED = 0.076509;
export const BANDS = [14.175, 18.118, 21.225, 24.94, 28.5];
export const GEOMETRY = JSON.parse(fs.readFileSync(new URL('./geometry.json', import.meta.url), 'utf8'));
const r6 = v => Math.round(v * 1e6) / 1e6 + 0;

// p: { Lt (tube above the clamp), L17, L15, L12, L10 (element lengths from the hole), d12, d10 (tip offsets) }, in m
export function topRows(p) {
  const z = CLAMP_Z, h = HOLE_R;
  const vert = (x, y, L) => [x, y, z, x, y, r6(z + L), 0.8, -1];
  const slope = (ux, uy, L, d) => [r6(h * ux), r6(h * uy), z, r6((h + d) * ux), r6((h + d) * uy), r6(z + Math.sqrt(L * L - d * d)), 0.8, -1];
  return [
    [0, 0, z, 0, 0, r6(z + p.Lt), 17.5, 22], [0, 0, z, 0, 0, 0.1, 17.5, 2],
    [0, 0, z, h, 0, z, 4, 1], [0, 0, z, 0, h, z, 4, 1], [0, 0, z, -h, 0, z, 4, 1], [0, 0, z, 0, -h, z, 4, 1],
    [0, 0, z, FEED, FEED, z, 4, 1], [FEED, FEED, 0.05, FEED, FEED, z, 1, -1],
    vert(h, 0, p.L17), vert(-h, 0, p.L15), slope(0, 1, p.L12, p.d12), slope(0, -1, p.L10, p.d10)];
}
const asWire = ([x1, y1, z1, x2, y2, z2, r, seg]) => ({ x1, y1, z1, x2, y2, z2, r, seg });

// the whole model; radials: the 65 rows of index.html VERTX_RADIALS (taken from the app, never retyped)
export function dModel(p, radials, name, comment) {
  return { name: name || 'VertX D study', freq: 14.175, comment: comment || '', wires: topRows(p).concat(radials).map(asWire),
    sources: [{ phase: 0, mag: 1, pos: 'w8b' }], loads: [], tls: [], objects: [], seg: {},
    ground: { height: 0, eps: 13, sigma: 0.005, type: 2, nf: 'sommerfeld' }, material: 1, z0: 50, ins: {}, boom: {},
    bands: BANDS.slice(), junctions: 'explicit' };
}
// the radial rows of VertX C (wires 11 to 75), from the app's own preset
export const radialsOf = C => C.wires.slice(10).map(w => [w.x1, w.y1, w.z1, w.x2, w.y2, w.z2, w.r, w.seg]);

if (import.meta.url === 'file://' + process.argv[1]) {
  for (const row of topRows(GEOMETRY.parameters)) console.log('    [' + row.join(', ') + '],');
}
