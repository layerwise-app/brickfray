import { drawBlock, slab, STAIRS, type Masonry, type StairParams } from './blocks';
import { CASTLE_STONE, WALK_TILE } from './castle-parts';
import { layout } from './fortress-layout';
import { F, Works, type Flight, type Kind, type Piece, type Roof } from './fortress-plan';
import { drawEdge, SEE_THROUGH } from './fortress-edge';
import { drawProp } from './fortress-props';
import { exposure, FORTRESS_TRIM, shedRoof } from './fortress-trim';
import type { Drawer, Element } from './plan';
import { drawRoof, roofHeight } from './roofs';
import { box, type PlanCollider } from './util';

export function fortressWorks(): Works {
  const w = new Works();
  layout(w);
  return w;
}

const WALL: Masonry = { colors: ['#a8a294', '#9c9588', '#b4ae9f'], variance: 0.3, lens: [3, 4, 2] };
const TIMBER: Masonry = { colors: ['#9a6a3f', '#8a5f3a', '#a67c52'], variance: 0.25, lens: [4, 6] };
const STYLE: Partial<Record<Kind, Masonry>> = {
  curtain: CASTLE_STONE,
  wall: WALL,
  screen: WALL,
  hall: { colors: ['#d3ccbb', '#c4bdab', '#ddd7c8', '#b9b2a2'], variance: 0.3, lens: [3, 4, 2, 5] },
  timber: TIMBER,
  stall: TIMBER,
  pillar: TIMBER,
  deck: TIMBER,
  tower: { colors: ['#7f8287', '#717479', '#8c8f93', '#676a6f'], variance: 0.3, lens: [3, 4, 2, 5] },
  rubble: { colors: ['#8f897c', '#7f796d', '#9c9588'], variance: 0.4, lens: [2, 3] },
  bank: { colors: ['#7d8276', '#6f7469', '#878c80'], variance: 0.4, lens: [2, 3, 5] },
  hay: { colors: ['#e3c25a', '#d6b24a', '#ecd06a'], variance: 0.3, lens: [2, 3], course: 0.64 }
};
const PLAIN: Masonry = { colors: ['#b8b1a3', '#a8a294'], variance: 0.25 };
/** Each district keeps its own stone for its low walls: ochre on the crag street, river grey on the river path, red sandstone in the west camp, mossy at the east farm. */
const MOSSY: Masonry = { colors: ['#8e9a7e', '#828f74', '#9aa588', '#76845f'], variance: 0.35, lens: [2, 3, 4] };
const RIVER: Masonry = { colors: ['#8f989c', '#848c91', '#9aa2a5', '#7a8287'], variance: 0.35, lens: [2, 3, 4] };
const SANDSTONE: Masonry = { colors: ['#b98f72', '#aa8269', '#c59d7f'], variance: 0.3, lens: [3, 4, 2] };
const OCHRE: Masonry = { colors: ['#c09a70', '#b38d66', '#caa67c', '#a7835e'], variance: 0.3, lens: [3, 4, 2] };
const LOCAL = new Set<Kind>(['wall', 'screen', 'parapet', 'block', 'prop']);

function styleOf(q: Piece): Masonry {
  const base = STYLE[q.kind] ?? PLAIN;
  if (!LOCAL.has(q.kind)) return base;
  const [x, z] = [(q.min[0] + q.max[0]) / 2, (q.min[2] + q.max[2]) / 2];
  if (z < F.laneNE) return OCHRE;
  if (z > F.laneSE) return RIVER;
  if (x < F.castle) return SANDSTONE;
  if (x > -F.castle) return MOSSY;
  return base;
}
const SURFACE: Partial<Record<Kind, 'wood' | 'foliage' | 'metal'>> = { timber: 'wood', deck: 'wood', stakes: 'wood', paling: 'wood', gate: 'wood', hay: 'foliage', hedge: 'foliage', grille: 'metal', rail: 'wood' };

const stairParams = (f: Flight): StairParams => ({
  ...f,
  rise: F.rise,
  run: F.run,
  style: f.wood ? { colors: ['#8a5f3a', '#9a6a3f'], variance: 0.3 } : CASTLE_STONE,
  surface: f.wood ? 'wood' : 'stone',
  topColor: f.wood ? '#b98a5a' : WALK_TILE
});

/** A gable roof as three stacked boxes: eaves to eaves, then narrowing under the slopes, so shots meet what is drawn. */
function roofColliders(r: Roof): PlanCollider[] {
  const H = roofHeight('gable', r) - 0.3;
  const acrossZ = r.face === 'n' || r.face === 's';
  const [a0, a1] = acrossZ ? [r.z0, r.z1] : [r.x0, r.x1];
  const mid = (a0 + a1) / 2;
  return [0, 1, 2].map((k) => {
    const half = ((a1 - a0) / 2) * (1 - k / 3);
    const [lo, hi] = [mid - half, mid + half];
    const [y0, y1] = [r.base + (H * k) / 3, r.base + (H * (k + 1)) / 3];
    return acrossZ ? box([r.x0, y0, lo], [r.x1, y1, hi], 'stone') : box([lo, y0, r.z0], [hi, y1, r.z1], 'stone');
  });
}

export const WORKS: Element<Works> = {
  colliders(w) {
    const out: PlanCollider[] = [];
    for (const q of w.pieces) {
      const surface = q.surface ?? SURFACE[q.kind] ?? 'stone';
      const extra = { walk: q.walk, bulletsPass: q.bulletsPass ?? (SEE_THROUGH.has(q.kind) || undefined) };
      for (const [a, b] of q.solid ?? [[q.min, q.max]]) out.push(box(a, b, surface, extra));
    }
    for (const f of w.flights) out.push(...STAIRS.colliders!(stairParams(f)));
    for (const r of w.roofs) out.push(...roofColliders(r));
    return out;
  },
  nav: (w) => [...w.seeds, ...w.flights.flatMap((f) => STAIRS.nav!(stairParams(f)))],
  draw(d, w) {
    for (const q of w.pieces) drawPiece(d, q, w.pieces);
    for (const f of w.flights) STAIRS.draw(d, stairParams(f));
    for (const r of w.roofs) {
      if (r.small) shedRoof(d, r);
      else drawRoof(d, { x0: r.x0, z0: r.z0, x1: r.x1, z1: r.z1, height: r.base, face: r.face, roof: 'gable', roofColor: r.color, wall: [r.wall], trim: '#e4ddcc' });
    }
    FORTRESS_TRIM.draw(d, w);
  }
};

function drawPiece(d: Drawer, q: Piece, all: Piece[]) {
  if (q.kind === 'wheel' || q.kind === 'barrier' || drawEdge(d, q)) return;
  if (q.kind === 'prop') return drawProp(d, q);
  if (q.kind === 'ford') {
    d.anim.water(q.min[0], q.min[2], q.max[0], q.max[2], F.water, '#3f8f96');
    drawBlock(d, { min: q.min, max: q.max, surface: 'stone', style: { colors: ['#6f6a5c'], variance: 0.2 }, faces: [], top: 'studs', topColor: '#7d7560' });
    return;
  }
  const e = exposure(q, all);
  if (!e.faces.length && !e.top) return;
  const style = styleOf(q);
  // Tops over 6 m are seen only from above the map: one flat skin instead of rows of plates.
  const high = e.top && !q.walk && q.max[1] >= 6.0;
  const top = q.kind === 'deck' || q.walk ? 'tiles' : e.top && !high ? (q.max[1] <= 2.5 ? 'studs' : 'tiles') : 'none';
  drawBlock(d, { min: q.min, max: q.max, surface: 'stone', style, faces: e.faces, top, topColor: q.kind === 'deck' ? '#b98a5a' : q.walk ? WALK_TILE : '#b8b1a3' });
  // Inset a centimetre: merlons and trims stand flush with the piece's faces.
  if (high) slab(d, [q.min[0] + 0.01, q.max[1], q.min[2] + 0.01], [q.max[0] - 0.01, q.max[1] + 0.012, q.max[2] - 0.01], '#b8b1a3');
}
