import type { Drawer } from './plan';
import { Pen } from './props-kit';
import { faceFrame, Rng, shade, type Face } from './util';

export type RoofKind = 'gable' | 'flat';

interface RoofSpec {
  x0: number;
  z0: number;
  x1: number;
  z1: number;
  height: number;
  face: Face;
  roof: RoofKind;
  roofColor: string;
  wall: string[];
  trim: string;
  seed?: number;
}

const PITCH = 0.75;

function depthOf(p: Pick<RoofSpec, 'x0' | 'z0' | 'x1' | 'z1' | 'face'>) {
  return p.face === 'n' || p.face === 's' ? p.z1 - p.z0 : p.x1 - p.x0;
}

export function roofHeight(kind: RoofKind, p: { x0: number; z0: number; x1: number; z1: number; face: Face }) {
  if (kind === 'flat') return 0.7;
  const depth = p.face === 'n' || p.face === 's' ? p.z1 - p.z0 : p.x1 - p.x0;
  return (depth / 2) * PITCH + 0.3;
}

/** Rise from one tile row to the next on a gable roof of this depth. */
function rowRise(D: number) {
  const rows = Math.max(3, Math.round((D / 2 + 0.3) / 0.42));
  return ((D / 2 + 0.3) / rows) * PITCH;
}

/**
 * Raises gable-roofed buildings so neighbours' tile rows never line up: their gable overhangs reach 0.2 m into each
 * other, and rows of the same depth whose heights differ by about a whole row step share a front face and z-fight.
 */
export function staggerGables<T extends { x0: number; z0: number; x1: number; z1: number; height: number; face: Face; roof: RoofKind }>(list: T[]): T[] {
  const done: T[] = [];
  const clear = (b: T, o: T, lift: number) => {
    const D = depthOf(b);
    const gap = o.height - b.height - lift;
    if (Math.abs(D - depthOf(o)) > 0.01 || (b.face === 'n' || b.face === 's') !== (o.face === 'n' || o.face === 's')) return Math.abs(gap) > 0.12;
    const step = rowRise(D);
    const off = ((gap % step) + step) % step;
    return off > 0.11 && off < step - 0.11;
  };
  return list.map((b) => {
    if (b.roof !== 'gable') return b;
    const near = done.filter((o) => o.roof === 'gable' && o.x0 <= b.x1 + 0.3 && b.x0 <= o.x1 + 0.3 && o.z0 <= b.z1 + 0.3 && b.z0 <= o.z1 + 0.3);
    let lift = 0;
    while (lift < 1 && !near.every((o) => clear(b, o, lift))) lift += 0.04;
    const out = { ...b, height: b.height + lift };
    done.push(out);
    return out;
  });
}

/** Gable roofs from overlapping slope rows (ridge parallel to the façade), or flat roofs with clutter. */
export function drawRoof(d: Drawer, p: RoofSpec) {
  const { f, length } = faceFrame(p.face, p.x0, p.z0, p.x1, p.z1);
  const t = new Pen(d, f);
  const D = depthOf(p);
  const base = p.height;
  const rng = new Rng(p.seed ?? Math.round(p.x0 * 7 + p.z1 * 5));
  if (p.roof === 'flat') {
    const c = shade(p.wall[0]!, -0.08);
    t.box(length / 2, base, -D / 2, length - 0.02, 0.08, D - 0.02, '#7c8389', undefined, 0);
    t.box(length / 2, base, -0.2, length, 0.7, 0.4, c, undefined, 0.02);
    t.box(length / 2, base, -D + 0.2, length, 0.7, 0.4, c, undefined, 0.02);
    for (const u of [0.2, length - 0.2]) t.box(u, base, -D / 2, 0.4, 0.7, D, c, undefined, 0.02);
    if (d.detail === 0) return;
    t.box(length / 2, base + 0.7, -0.2, length + 0.06, 0.12, 0.48, p.trim, undefined, 0.02);
    const ac = rng.range(1.5, length - 2.5);
    t.box(ac, base + 0.08, -D / 2, 1.4, 0.9, 1.0, '#b7bcc2', 'metal', 0.03);
    t.cyl(ac, base + 0.98, -D / 2, 0.36, 0.06, '#545c63', 'metal');
    if (length > 7) {
      const tx = length - ac > ac ? length - 2 : 2;
      for (const sx of [-0.5, 0.5]) for (const sz of [-0.5, 0.5]) t.box(tx + sx, base + 0.08, -D / 2 + sz, 0.1, 1.2, 0.1, '#545c63', 'metal', 0);
      t.cyl(tx, base + 1.28, -D / 2, 0.75, 1.3, '#9a6a3f', undefined, 0.04);
      t.cone(tx, base + 2.58, -D / 2, 0.8, 0.1, 0.5, '#6e4a2f', undefined, t.segs);
    }
    return;
  }
  const rise = (D / 2) * PITCH;
  const over = 0.3;
  const c = p.roofColor;
  if (d.detail === 0) {
    // Prism geometry is cached by key: the key carries everything its profile depends on.
    t.prism(`roof-low:${D}`, [[over, -0.05], [-D / 2, rise], [-D - over, -0.05]].map(([z, y]) => [z!, y!]) as [number, number][], length + 0.4, length / 2, base, -0, c);
    t.prism(`gable:${D}`, [[0, 0], [-D / 2, rise], [-D, 0]], length - 0.02, length / 2, base, 0, shade(p.wall[0]!, -0.1));
    return;
  }
  const rows = Math.max(3, Math.round((D / 2 + over) / 0.42));
  const run = (D / 2 + over) / rows;
  const dy = run * PITCH;
  const segs = Math.max(1, Math.round(length / 3.2));
  const segLen = (length + 0.4) / segs;
  for (const side of [1, -1]) {
    for (let k = 0; k < rows; k++) {
      const zf = side === 1 ? over - k * run : -D - over + k * run;
      const zb = zf - side * run * 1.6;
      // Profiles are relative to the eaves (placed at `base`): cached geometry is shared across buildings of every height.
      const y0 = -0.05 + k * dy;
      const prof: [number, number][] = [
        [zf, y0],
        [zf, y0 + 0.1],
        // The back edge dips under the next row up: on the shared slope plane the two would z-fight.
        [zb, y0 + 0.07 + run * 1.6 * PITCH],
        [zb, y0]
      ];
      const key = `roof-row:${side}:${run.toFixed(3)}:${k}:${D}`;
      // Rows overlap their neighbours: odd rows reach 3 cm further at the gables, so the end caps never share a plane.
      const reach = k % 2 ? 0.03 : 0;
      for (let s = 0; s < segs; s++) {
        const tint = (k + s) % 3 === 0 ? shade(c, 0.07) : (k + s) % 3 === 1 ? c : shade(c, -0.06);
        const u0 = -0.2 + segLen * s + 0.005 - (s === 0 ? reach : 0);
        const u1 = -0.2 + segLen * (s + 1) - 0.005 + (s === segs - 1 ? reach : 0);
        t.prism(key, prof, u1 - u0, (u0 + u1) / 2, base, 0, tint);
      }
    }
  }
  t.box(length / 2, base + rise - 0.02, -D / 2, length + 0.44, 0.22, 0.36, shade(c, -0.2), undefined, 0.04);
  t.prism(`gable:${D}`, [[0, 0], [-D / 2, rise], [-D, 0]], length - 0.02, length / 2, base, 0, shade(p.wall[0]!, -0.1));
  const chimneys = length > 8 ? 2 : 1;
  for (let i = 0; i < chimneys; i++) {
    const u = chimneys === 1 ? length * 0.7 : length * (0.22 + i * 0.56);
    const cz = -D / 2 - 0.8;
    t.box(u, base + rise * 0.5, cz, 0.8, rise * 0.5 + 1.0, 0.8, shade(p.wall[0]!, -0.05), undefined, 0.02);
    t.box(u, base + rise + 1.0, cz, 0.96, 0.16, 0.96, p.trim, undefined, 0.02);
    if (d.detail >= 2) t.cyl(u, base + rise + 1.16, cz, 0.16, 0.3, '#7c8389', 'metal', 0.02);
  }
}
