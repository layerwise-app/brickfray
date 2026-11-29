import { describe, expect, test } from 'vitest';
import { MAPS } from './index';
import { auditProfile, collectPieces, coplanar, floating, type Piece } from './map-audit';
import { FLAG_STRINGS } from './temple-dressing';

// Why each remaining coplanar overlap is tolerated. Counts are the most seen at detail 0 or 2; a new overlap, or more of an
// allowed one, fails the test.
const FAR = 'far backdrop (60–240 m): ground-tile skirts and flats meeting edge-on, under a pixel at that range';
const SLIVER = 'joint slivers where parts abut; the largest is under 5 dm²';
const CONTACT = 'a face pressed flat against a hollow wall (siding or panel body); hidden, but the detector cannot see the wall behind it';
const UNDERSIDE = 'downward faces inside a roof or gantry, not visible from any walkable spot';
const UNDERGROUND = 'faces below the street surface (canal walls, footings)';
const TRIM = 'trim bands sharing a face with the masonry they sit on, a few cm tall; no flicker seen at play distance';
const RIDGE = 'back faces of the top tile rows where two staggered gable overhangs cross; the higher roof covers them';
const MASONRY = 'temple rock and plinth courses whose staggered blocks share faces; mostly hidden between courses';
const ROCKS = 'random rock clusters whose boulders share faces';
const SHIP = 'ship hull side and its cap rail';

const ALLOW: [map: string, a: string, b: string, max: number, why: string][] = [
  ['docks', 'crane', 'crane', 1, UNDERSIDE],
  ['docks', 'crane', 'docks-blocks', 8, CONTACT],
  ['docks', 'docks-balcony', 'docks-balcony', 2, SLIVER],
  ['docks', 'docks-balcony', 'docks-blocks', 8, CONTACT],
  ['docks', 'docks-blocks', 'docks-blocks', 6, CONTACT],
  ['docks', 'docks-blocks', 'docks-cover', 2, SLIVER],
  ['docks', 'docks-blocks', 'docks-yard', 2, CONTACT],
  ['docks', 'docks-blocks', 'props-harbor', 30, CONTACT],
  ['docks', 'docks-blocks', 'props-street', 4, SLIVER],
  ['docks', 'docks-blocks', 'props-vehicles', 2, CONTACT],
  ['docks', 'docks-blocks', 'warehouse', 24, CONTACT],
  ['docks', 'docks-customs', 'docks-customs', 40, TRIM],
  ['docks', 'docks-ground', 'docks-ground', 42, SLIVER],
  ['docks', 'docks-ground', 'docks-parts', 5, SLIVER],
  ['docks', 'docks-parts', 'docks-parts', 12, SLIVER],
  ['docks', 'docks-parts', 'docks-quay', 2, SLIVER],
  ['docks', 'docks-ship', 'docks-ship', 2, SHIP],
  ['docks', 'docks-yard', 'docks-yard', 18, SLIVER],
  ['docks', 'props-harbor', 'props-harbor', 37, SLIVER],
  ['docks', 'warehouse', 'warehouse', 2, SLIVER],
  ['docks', 'warehouse', 'warehouse-dressing', 2, SLIVER],
  ['docks', '~backdrop-docks', '~backdrop-docks', 13, FAR],
  ['fortress', 'blocks', 'blocks', 1, SLIVER],
  ['fortress', 'blocks', 'fortress-trim', 160, TRIM],
  ['fortress', 'blocks', 'roofs', 1, SLIVER],
  ['fortress', 'fortress-dressing', 'fortress-dressing', 2, SLIVER],
  ['fortress', 'fortress-edge', 'fortress-edge', 2, TRIM],
  ['fortress', 'fortress-props', 'fortress-props', 3, SLIVER],
  ['fortress', 'fortress-trim', 'fortress-trim', 2, UNDERSIDE],
  ['fortress', '~backdrop', '~backdrop', 117, FAR],
  ['fortress', '~fortress-outside', '~fortress-outside', 5, FAR],
  ['fortress', '~fortress-village', '~fortress-village', 2, FAR],
  ['plaza', 'blocks', 'blocks', 4, UNDERGROUND],
  ['plaza', 'blocks', 'facade', 83, TRIM],
  ['plaza', 'blocks', 'plaza-landmarks', 4, SLIVER],
  ['plaza', 'blocks', 'plaza-things', 2, SLIVER],
  ['plaza', 'blocks', '~plaza-backdrop', 9, UNDERGROUND],
  ['plaza', 'facade', 'facade', 48, TRIM],
  ['plaza', 'facade', 'plaza-ground', 4, SLIVER],
  ['plaza', 'facade', 'plaza-things', 5, SLIVER],
  ['plaza', 'facade', 'plaza-town', 1, CONTACT],
  ['plaza', 'facade', 'roofs', 18, TRIM],
  ['plaza', 'plaza-ground', 'plaza-things', 6, SLIVER],
  ['plaza', 'plaza-ground', 'plaza-town', 10, SLIVER],
  ['plaza', 'plaza-landmarks', 'plaza-landmarks', 22, SLIVER],
  ['plaza', 'plaza-things', 'plaza-things', 52, SLIVER],
  ['plaza', 'plaza-things', 'plaza-town', 8, SLIVER],
  ['plaza', 'plaza-town', 'plaza-town', 10, SLIVER],
  ['plaza', 'props-nature', 'props-nature', 1, SLIVER],
  ['plaza', '~plaza-backdrop', '~plaza-backdrop', 79, FAR],
  ['plaza', '~skyline', '~skyline', 15, FAR],
  ['temple', 'blocks', 'blocks', 452, MASONRY],
  ['temple', 'blocks', 'facade', 12, TRIM],
  ['temple', 'blocks', 'temple-ornament', 7, TRIM],
  ['temple', 'blocks', 'temple-parts', 11, SLIVER],
  ['temple', 'roofs', 'roofs', 4, RIDGE],
  ['temple', 'temple-ornament', 'temple-ornament', 8, TRIM],
  ['temple', 'temple-things', 'temple-things', 19, ROCKS],
  ['temple', '~blocks', '~blocks', 51, FAR],
];

const file = (p: Piece) => (p.site.startsWith('backdrop') ? '~' : '') + p.site.replace(/^backdrop /, '').split(' < ')[0]!.replace(/:\d+$/, '').replace(/\.ts$/, '');

describe.each(Object.values(MAPS))('$id', (map) => {
  test.each([0, 2] as const)('detail %i: nothing floats, no unexplained coplanar faces', (detail) => {
    const pieces = collectPieces(map, auditProfile(detail));
    expect(floating(pieces).map((g) => g.sites[0])).toEqual([]);
    const counts = new Map<string, number>();
    for (const o of coplanar(pieces)) {
      const key = [file(o.a), file(o.b)].sort().join(' x ');
      counts.set(key, (counts.get(key) ?? 0) + 1);
    }
    const allowed = new Map(ALLOW.filter((r) => r[0] === map.id).map(([, a, b, max]) => [[a, b].sort().join(' x '), max]));
    const over = [...counts].filter(([k, n]) => n > (allowed.get(k) ?? 0)).map(([k, n]) => `${k}: ${n} (allowed ${allowed.get(k) ?? 0})`);
    expect(over).toEqual([]);
  }, 180_000);
});

test('temple: both ends of every prayer-flag string are tied to something', () => {
  const temple = Object.values(MAPS).find((m) => m.id === 'temple')!;
  const solid = collectPieces(temple, auditProfile(2)).filter((p) => !/temple-props\.ts:\d+ < temple-dressing/.test(p.site));
  const tied = ([x, y, z]: [number, number, number]) =>
    solid.some((p) => p.min.x - 0.05 <= x && x <= p.max.x + 0.05 && p.min.y - 0.05 <= y && y <= p.max.y + 0.05 && p.min.z - 0.05 <= z && z <= p.max.z + 0.05);
  expect(FLAG_STRINGS.flatMap((f) => [f.a, f.b]).filter((e) => !tied(e))).toEqual([]);
}, 180_000);
