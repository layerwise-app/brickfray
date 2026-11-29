import * as THREE from 'three';
import { BrickBuilder } from '../engine/bricks';
import type { Kit } from '../engine/kit';
import type { Materials } from '../engine/materials';
import { QUALITY, type QualityProfile } from '../engine/quality';
import { Anim } from './anim';
import { Drawer, Plan, type Element } from './plan';
import { Siding } from './siding';
import type { MapDefinition } from './types';

/** One drawn piece of a map in world space: a part, a sheeting box, a ground tile, water or a flag. */
export interface Piece {
  id: number;
  kind: 'part' | 'siding' | 'flat' | 'ground' | 'water' | 'flag';
  key: string;
  color: string;
  finish: string;
  /** The map code that drew it (file:line, innermost first). */
  site: string;
  distant: boolean;
  min: THREE.Vector3;
  max: THREE.Vector3;
  /** Oriented box: center, unit axes, half extents. */
  c: THREE.Vector3;
  axes: [THREE.Vector3, THREE.Vector3, THREE.Vector3];
  half: THREE.Vector3;
  geometry?: THREE.BufferGeometry;
  matrix?: THREE.Matrix4;
  /** Ground tiles: where their side walls stop (they run from here up to the top). */
  base?: number;
}

const DONE = new Error('map-audit: collected');
const WORLD_FRAME = /world\/([\w-]+\.ts):(\d+)/;
const HELPERS = /\/(plan|props-kit|map-audit|geo|util|masonry|siding|anim)\.ts/;

function siteOf(stack: string | undefined) {
  const out: string[] = [];
  for (const line of (stack ?? '').split('\n').slice(2)) {
    if (HELPERS.test(line)) continue;
    const m = WORLD_FRAME.exec(line);
    if (m) out.push(`${m[1]}:${m[2]}`);
    if (out.length === 3) break;
  }
  return out.join(' < ');
}

function obb(piece: Omit<Piece, 'c' | 'axes' | 'half' | 'min' | 'max'>, local: THREE.Box3, matrix: THREE.Matrix4): Piece {
  const c = local.getCenter(new THREE.Vector3()).applyMatrix4(matrix);
  const size = local.getSize(new THREE.Vector3());
  const e = matrix.elements;
  const cols = [0, 1, 2].map((i) => new THREE.Vector3(e[i * 4], e[i * 4 + 1], e[i * 4 + 2]));
  const half = new THREE.Vector3();
  const axes = cols.map((v, i) => {
    const len = v.length();
    half.setComponent(i, (size.getComponent(i) * len) / 2);
    return len > 0 ? v.divideScalar(len) : v.set(i === 0 ? 1 : 0, i === 1 ? 1 : 0, i === 2 ? 1 : 0);
  }) as Piece['axes'];
  const world = local.clone().applyMatrix4(matrix);
  return { ...piece, c, axes, half, min: world.min, max: world.max };
}

function boxPiece(piece: Omit<Piece, 'c' | 'axes' | 'half' | 'min' | 'max'>, min: THREE.Vector3, max: THREE.Vector3): Piece {
  return obb(piece, new THREE.Box3(min, max), new THREE.Matrix4());
}

/** Tier used for an audit: the given detail with sharp boxes and no studs, so faces keep their full extent. */
export function auditProfile(detail: 0 | 1 | 2): QualityProfile {
  const base = [QUALITY.low, QUALITY.medium, QUALITY.high][detail]!;
  return { ...base, bevel: 0, studSegments: 0 };
}

/** Every piece a map's build draws, with where it was drawn from. */
export function collectPieces(map: MapDefinition, profile: QualityProfile): Piece[] {
  const pieces: Piece[] = [];
  let site = '';
  let inDraw = false;
  let distant = false;
  const base = { finish: 'plastic', distant: false };
  const P = Plan.prototype as unknown as { add: Plan['add'] };
  const B = BrickBuilder.prototype as unknown as { push(...a: unknown[]): void; placements?: unknown };
  const S = Siding.prototype as unknown as { box: Siding['box'] };
  const D = Drawer.prototype as unknown as { bake: unknown; distant: Drawer['distant'] };
  const A = Anim.prototype as unknown as { flag: Anim['flag']; water: Anim['water'] };
  const saved = { add: P.add, push: B.push, box: S.box, bake: D.bake, distantFn: D.distant, flag: A.flag, water: A.water };
  const prevLimit = Error.stackTraceLimit;
  Error.stackTraceLimit = 14;
  let drawer: Drawer | null = null;
  const seen = new Set<object>();
  const groundTile = (t: Drawer['ground'][number], at: string) => {
    seen.add(t);
    const lo = Math.min(t.base ?? 0, t.y - 0.4);
    pieces.push(boxPiece({ id: pieces.length, kind: 'ground', key: 'ground', color: new THREE.Color(t.color).getHexString(), site: at, ...base, base: t.base ?? 0 }, new THREE.Vector3(t.x0, lo, t.z0), new THREE.Vector3(t.x1, t.y, t.z1)));
  };
  try {
    P.add = function (this: Plan, el: Element<unknown>, p: unknown) {
      const at = siteOf(new Error().stack);
      const wrapped = Object.create(el) as Element<unknown>;
      wrapped.draw = function (d, q) {
        site = at;
        inDraw = true;
        const before = d.ground.length;
        try {
          el.draw.call(this, d, q);
        } finally {
          inDraw = false;
        }
        for (const t of d.ground.slice(before)) groundTile(t, at);
      };
      return saved.add.call(this, wrapped, p) as Plan;
    } as Plan['add'];
    D.distant = function (this: Drawer, fn: () => void) {
      distant = true;
      try {
        saved.distantFn.call(this, fn);
      } finally {
        distant = false;
      }
    };
    B.push = function (this: { placements: { key: string; geometry: () => THREE.BufferGeometry; matrix: THREE.Matrix4; color: THREE.Color; finish: string }[] }, ...args: unknown[]) {
      saved.push.apply(this, args);
      const pl = this.placements[this.placements.length - 1]!;
      const g = pl.geometry();
      if (!g.boundingBox) g.computeBoundingBox();
      const where = inDraw ? `${siteOf(new Error().stack) || site}` : `backdrop ${siteOf(new Error().stack)}`;
      pieces.push(obb({ id: pieces.length, kind: 'part', key: pl.key, color: pl.color.getHexString(), finish: pl.finish, site: where, distant, geometry: g, matrix: pl.matrix.clone() }, g.boundingBox!, pl.matrix));
    };
    S.box = function (this: Siding, min, max, color) {
      saved.box.call(this, min, max, color);
      const where = inDraw ? siteOf(new Error().stack) || site : `backdrop ${siteOf(new Error().stack)}`;
      pieces.push(boxPiece({ id: pieces.length, kind: (this as unknown as { plain: boolean }).plain ? 'flat' : 'siding', key: 'siding', color: new THREE.Color(color).getHexString(), site: where, ...base }, new THREE.Vector3(...min), new THREE.Vector3(...max)));
    };
    A.flag = function (this: Anim, origin, yaw, width, height, colors, hang, pattern) {
      saved.flag.call(this, origin, yaw, width, height, colors, hang, pattern);
      const where = siteOf(new Error().stack) || site;
      const o = new THREE.Vector3(...origin);
      pieces.push(boxPiece({ id: pieces.length, kind: 'flag', key: hang ? 'banner' : 'flag', color: colors[0] ?? '', site: where, ...base }, o.clone().addScalar(-0.03), o.clone().addScalar(0.03)));
    };
    A.water = function (this: Anim, x0, z0, x1, z1, y, color) {
      saved.water.call(this, x0, z0, x1, z1, y, color);
      pieces.push(boxPiece({ id: pieces.length, kind: 'water', key: 'water', color, site, ...base }, new THREE.Vector3(Math.min(x0, x1), y - 6, Math.min(z0, z1)), new THREE.Vector3(Math.max(x0, x1), y, Math.max(z0, z1))));
    };
    D.bake = function (this: Drawer) {
      drawer = this;
      for (const t of this.ground) if (!seen.has(t)) groundTile(t, 'backdrop');
      throw DONE;
    };
    const kit = { profile, materials: {} as Materials } satisfies Kit;
    try {
      map.build(kit);
    } catch (e) {
      if (e !== DONE) throw e;
    }
  } finally {
    Object.assign(P, { add: saved.add });
    Object.assign(B, { push: saved.push });
    Object.assign(S, { box: saved.box });
    Object.assign(D, { bake: saved.bake, distant: saved.distantFn });
    Object.assign(A, { flag: saved.flag, water: saved.water });
    Error.stackTraceLimit = prevLimit;
  }
  if (!drawer) throw new Error(`${map.id}: build never reached bake`);
  return pieces;
}

/** Grid over XZ for neighbour queries; pieces larger than `big` cells go to a shared list. */
class Grid {
  private cells = new Map<string, number[]>();
  private big: number[] = [];
  constructor(
    private readonly size: number,
    pieces: Piece[]
  ) {
    for (const p of pieces) {
      const [i0, i1, k0, k1] = this.range(p.min, p.max, 0);
      if ((i1 - i0 + 1) * (k1 - k0 + 1) > 64) {
        this.big.push(p.id);
        continue;
      }
      for (let i = i0; i <= i1; i++) for (let k = k0; k <= k1; k++) {
        const key = `${i},${k}`;
        const list = this.cells.get(key);
        if (list) list.push(p.id);
        else this.cells.set(key, [p.id]);
      }
    }
  }
  private range(min: THREE.Vector3, max: THREE.Vector3, pad: number) {
    const s = this.size;
    return [Math.floor((min.x - pad) / s), Math.floor((max.x + pad) / s), Math.floor((min.z - pad) / s), Math.floor((max.z + pad) / s)] as const;
  }
  at(x: number, z: number) {
    const i = Math.floor(x / this.size);
    const k = Math.floor(z / this.size);
    return [...(this.cells.get(`${i},${k}`) ?? []), ...this.big];
  }
  near(p: Piece, pad: number) {
    const out = new Set<number>(this.big);
    const [i0, i1, k0, k1] = this.range(p.min, p.max, pad);
    for (let i = i0; i <= i1; i++) for (let k = k0; k <= k1; k++) for (const id of this.cells.get(`${i},${k}`) ?? []) out.add(id);
    out.delete(p.id);
    return out;
  }
}

const tmp = new THREE.Vector3();
const AXES: THREE.Vector3[] = [];

/** Oriented boxes `a` and `b`, each grown by `tol`, overlap (separating axis test). */
export function touching(a: Piece, b: Piece, tol: number) {
  for (let i = 0; i < 3; i++) {
    if (a.min.getComponent(i) > b.max.getComponent(i) + tol || b.min.getComponent(i) > a.max.getComponent(i) + tol) return false;
  }
  AXES.length = 0;
  AXES.push(...a.axes, ...b.axes);
  for (const u of a.axes) for (const v of b.axes) {
    const x = new THREE.Vector3().crossVectors(u, v);
    if (x.lengthSq() > 1e-8) AXES.push(x.normalize());
  }
  tmp.subVectors(b.c, a.c);
  for (const L of AXES) {
    const ra = a.half.x * Math.abs(a.axes[0].dot(L)) + a.half.y * Math.abs(a.axes[1].dot(L)) + a.half.z * Math.abs(a.axes[2].dot(L)) + tol;
    const rb = b.half.x * Math.abs(b.axes[0].dot(L)) + b.half.y * Math.abs(b.axes[1].dot(L)) + b.half.z * Math.abs(b.axes[2].dot(L)) + tol;
    if (Math.abs(tmp.dot(L)) > ra + rb) return false;
  }
  return true;
}

export interface FloatGroup {
  /** Gap below the group to whatever lies under it (Infinity: nothing). */
  lowest: number;
  pieces: Piece[];
  sites: string[];
}

/**
 * Groups pieces that touch (within `tol`), then returns the groups that touch neither the ground, water, the map's
 * lowest level nor a grounded group: things hanging in the air.
 */
export function floating(pieces: Piece[], tol = 0.02): FloatGroup[] {
  const parent = pieces.map((_, i) => i);
  const find = (i: number): number => (parent[i] === i ? i : (parent[i] = find(parent[i]!)));
  const grid = new Grid(4, pieces);
  for (const a of pieces) {
    for (const id of grid.near(a, tol)) {
      if (id < a.id) continue;
      const b = pieces[id]!;
      if (find(a.id) === find(b.id)) continue;
      if (touching(a, b, tol)) parent[find(a.id)] = find(b.id);
    }
  }
  const floor = Math.min(...pieces.filter((p) => p.kind === 'ground' || p.kind === 'water').map((p) => p.max.y));
  const grounded = new Set<number>();
  // The world's base plane (y = 0) counts as ground too: far scenery stands on it past the last ground tile.
  for (const p of pieces) if (p.kind === 'ground' || p.kind === 'water' || p.min.y <= floor + tol || Math.abs(p.min.y) <= tol) grounded.add(find(p.id));
  const groups = new Map<number, Piece[]>();
  for (const p of pieces) {
    const r = find(p.id);
    if (grounded.has(r)) continue;
    const list = groups.get(r) ?? [];
    list.push(p);
    groups.set(r, list);
  }
  return [...groups.values()].map((list) => ({ lowest: Math.min(...list.map((p) => p.min.y)), pieces: list, sites: [...new Set(list.map((p) => p.site))] }));
}

type P2 = [number, number];

function clip(a: P2[], b: P2[]) {
  // Sutherland–Hodgman: clip a by convex b (both counter-clockwise).
  let out = a;
  for (let i = 0; i < b.length && out.length; i++) {
    const [px, py] = b[i]!;
    const [qx, qy] = b[(i + 1) % b.length]!;
    const side = (x: number, y: number) => (qx - px) * (y - py) - (qy - py) * (x - px);
    const input = out;
    out = [];
    for (let k = 0; k < input.length; k++) {
      const cur = input[k]!;
      const prev = input[(k + input.length - 1) % input.length]!;
      const sc = side(cur[0], cur[1]);
      const sp = side(prev[0], prev[1]);
      if (sc >= 0) {
        if (sp < 0) out.push(cross(prev, cur, sp, sc));
        out.push(cur);
      } else if (sp >= 0) out.push(cross(prev, cur, sp, sc));
    }
  }
  return out;
}
const cross = (a: P2, b: P2, sa: number, sb: number): P2 => {
  const t = sa / (sa - sb);
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
};
const area = (p: P2[]) => {
  let s = 0;
  for (let i = 0; i < p.length; i++) {
    const [x0, y0] = p[i]!;
    const [x1, y1] = p[(i + 1) % p.length]!;
    s += x0 * y1 - x1 * y0;
  }
  return s / 2;
};

const BOXLIKE = /^custom:(ubox|box:|part:)/;
const inverses = new WeakMap<Piece, THREE.Matrix4>();
const local = new THREE.Vector3();
const DIR = new THREE.Vector3(1, 0.00131, 0.00217).normalize();
const ray = new THREE.Ray();
const ta = new THREE.Vector3();
const tb = new THREE.Vector3();
const tc = new THREE.Vector3();
const hit = new THREE.Vector3();

/** `pt` lies inside piece `p` (boxes by their bounds, other parts by ray parity on their mesh). */
export function inside(p: Piece, pt: THREE.Vector3) {
  if (pt.x < p.min.x || pt.y < p.min.y || pt.z < p.min.z || pt.x > p.max.x || pt.y > p.max.y || pt.z > p.max.z) return false;
  if (!p.geometry || !p.matrix) return true;
  let inv = inverses.get(p);
  if (!inv) inverses.set(p, (inv = p.matrix.clone().invert()));
  local.copy(pt).applyMatrix4(inv);
  const bb = p.geometry.boundingBox!;
  if (!bb.containsPoint(local)) return false;
  if (BOXLIKE.test(p.key)) return true;
  const pos = p.geometry.getAttribute('position');
  const idx = p.geometry.index;
  const count = idx ? idx.count : pos.count;
  ray.set(local, DIR);
  let crossings = 0;
  for (let i = 0; i + 2 < count; i += 3) {
    ta.fromBufferAttribute(pos, idx ? idx.getX(i) : i);
    tb.fromBufferAttribute(pos, idx ? idx.getX(i + 1) : i + 1);
    tc.fromBufferAttribute(pos, idx ? idx.getX(i + 2) : i + 2);
    if (ray.intersectTriangle(ta, tb, tc, false, hit)) crossings++;
  }
  return crossings % 2 === 1;
}

export interface Overlap {
  a: Piece;
  b: Piece;
  /** Overlap area left in view (not buried inside a third solid), m². */
  area: number;
  normal: [number, number, number];
  at: [number, number, number];
}

interface Bucket {
  n: THREE.Vector3;
  d: number;
  tris: { piece: number; v: number[] }[];
}

/**
 * Faces of different pieces lying on the same plane (within `eps`), facing the same way and overlapping in view by
 * more than `minArea`, in different colours or finishes: they z-fight. Overlaps buried inside another solid don't
 * show and don't count; downward faces at ground level are never seen.
 */
export function coplanar(pieces: Piece[], { eps = 0.001, minArea = 0.0004 } = {}): Overlap[] {
  const buckets = new Map<string, Bucket>();
  const a = new THREE.Vector3();
  const b = new THREE.Vector3();
  const c = new THREE.Vector3();
  const n = new THREE.Vector3();
  for (const p of pieces) {
    const tris = trianglesOf(p);
    for (let t = 0; t + 8 < tris.length; t += 9) {
      a.fromArray(tris, t);
      b.fromArray(tris, t + 3);
      c.fromArray(tris, t + 6);
      n.subVectors(b, a).cross(tmp.subVectors(c, a));
      const twice = n.length();
      if (twice < 2e-5) continue;
      n.divideScalar(twice);
      const d = n.dot(a);
      if (n.y < -0.9 && d > -0.05) continue;
      const key = `${Math.round(n.x * 200)},${Math.round(n.y * 200)},${Math.round(n.z * 200)}|${Math.round(d / eps)}`;
      let bucket = buckets.get(key);
      if (!bucket) buckets.set(key, (bucket = { n: n.clone(), d, tris: [] }));
      bucket.tris.push({ piece: p.id, v: tris.slice(t, t + 9) });
    }
  }
  const grid = new Grid(4, pieces);
  const pairs = new Map<string, Overlap & { sx: number; sy: number; sz: number; w: number }>();
  const q = new THREE.Vector3();
  for (const [key, bucket] of buckets) {
    const [qn, qd] = key.split('|');
    const next = buckets.get(`${qn}|${Number(qd) + 1}`);
    const all = [...bucket.tris.map((t) => ({ ...t, own: true })), ...(next?.tris ?? []).map((t) => ({ ...t, own: false }))];
    if (all.length < 2 || new Set(all.map((t) => t.piece)).size < 2) continue;
    const N = bucket.n;
    const u = Math.abs(N.y) < 0.9 ? new THREE.Vector3(0, 1, 0).cross(N).normalize() : new THREE.Vector3(1, 0, 0).cross(N).normalize();
    const v = new THREE.Vector3().crossVectors(N, u);
    const flat = all.map((t) => {
      const pts: P2[] = [0, 3, 6].map((k) => [t.v[k]! * u.x + t.v[k + 1]! * u.y + t.v[k + 2]! * u.z, t.v[k]! * v.x + t.v[k + 1]! * v.y + t.v[k + 2]! * v.z]);
      if (area(pts) < 0) pts.reverse();
      return { ...t, pts, minU: Math.min(...pts.map((p) => p[0])), maxU: Math.max(...pts.map((p) => p[0])) };
    });
    flat.sort((x, y) => x.minU - y.minU);
    for (let i = 0; i < flat.length; i++) {
      const A = flat[i]!;
      for (let j = i + 1; j < flat.length && flat[j]!.minU < A.maxU; j++) {
        const B = flat[j]!;
        if ((!A.own && !B.own) || A.piece === B.piece) continue;
        const pa = pieces[A.piece]!;
        const pb = pieces[B.piece]!;
        if (pa.color === pb.color && pa.finish === pb.finish) continue;
        const poly = clip(A.pts, B.pts);
        const s = poly.length > 2 ? Math.abs(area(poly)) : 0;
        if (s < 1e-6) continue;
        // Sample the shared patch just in front of the faces: buried samples are hidden by a third solid.
        const cx = poly.reduce((acc, p) => acc + p[0], 0) / poly.length;
        const cy = poly.reduce((acc, p) => acc + p[1], 0) / poly.length;
        const samples: P2[] = [[cx, cy], ...poly.map(([x, y]) => [x + (cx - x) * 0.25, y + (cy - y) * 0.25] as P2)];
        let shown = 0;
        let sx = 0;
        let sy = 0;
        let sz = 0;
        for (const [x, y] of samples) {
          let buried = false;
          // A solid within a couple of centimetres in front hides the patch (a crevice you only see edge-on).
          for (const off of [0.004, 0.012, 0.025]) {
            q.copy(u).multiplyScalar(x).addScaledVector(v, y).addScaledVector(N, bucket.d + off);
            for (const id of grid.at(q.x, q.z)) {
              if (inside(pieces[id]!, q)) {
                buried = true;
                break;
              }
            }
            if (buried) break;
          }
          if (buried) continue;
          q.copy(u).multiplyScalar(x).addScaledVector(v, y).addScaledVector(N, bucket.d + 0.004);
          if (!buried) {
            shown++;
            sx += q.x;
            sy += q.y;
            sz += q.z;
          }
        }
        if (!shown) continue;
        const seen = (s * shown) / samples.length;
        const pk = pa.id < pb.id ? `${pa.id}:${pb.id}` : `${pb.id}:${pa.id}`;
        const o = pairs.get(pk);
        if (o) {
          o.area += seen;
          o.sx += sx;
          o.sy += sy;
          o.sz += sz;
          o.w += shown;
        } else {
          const [lo, hi] = pa.id < pb.id ? [pa, pb] : [pb, pa];
          pairs.set(pk, { a: lo, b: hi, area: seen, normal: [N.x, N.y, N.z], at: [0, 0, 0], sx, sy, sz, w: shown });
        }
      }
    }
  }
  const r2 = (x: number) => Math.round(x * 100) / 100;
  return [...pairs.values()]
    .filter((o) => o.area > minArea)
    .map(({ sx, sy, sz, w, ...o }) => ({ ...o, at: [r2(sx / w), r2(sy / w), r2(sz / w)] as [number, number, number] }));
}

/** World-space triangles of a piece, 9 floats each. */
function trianglesOf(p: Piece): number[] {
  if (p.kind === 'flag' || p.kind === 'water') return [];
  if (p.geometry && p.matrix) {
    const pos = p.geometry.getAttribute('position');
    const idx = p.geometry.index;
    const out: number[] = [];
    const count = idx ? idx.count : pos.count;
    for (let i = 0; i < count; i++) {
      tmp.fromBufferAttribute(pos, idx ? idx.getX(i) : i).applyMatrix4(p.matrix);
      out.push(tmp.x, tmp.y, tmp.z);
    }
    return out;
  }
  // Axis-aligned box: siding has no bottom; ground tiles draw their top, and side walls from `base` up (engine/ground.ts).
  const m = p.min.clone();
  const M = p.max;
  if (p.kind === 'ground') {
    m.y = p.base ?? 0;
    if (M.y - m.y <= 0.001) return [...[m.x, M.y, M.z, M.x, M.y, M.z, M.x, M.y, m.z], ...[m.x, M.y, M.z, M.x, M.y, m.z, m.x, M.y, m.z]];
  }
  const quad = (q: number[][]) => [...q[0]!, ...q[1]!, ...q[2]!, ...q[0]!, ...q[2]!, ...q[3]!];
  return [
    ...quad([[m.x, m.y, M.z], [M.x, m.y, M.z], [M.x, M.y, M.z], [m.x, M.y, M.z]]),
    ...quad([[M.x, m.y, m.z], [m.x, m.y, m.z], [m.x, M.y, m.z], [M.x, M.y, m.z]]),
    ...quad([[M.x, m.y, M.z], [M.x, m.y, m.z], [M.x, M.y, m.z], [M.x, M.y, M.z]]),
    ...quad([[m.x, m.y, m.z], [m.x, m.y, M.z], [m.x, M.y, M.z], [m.x, M.y, m.z]]),
    ...quad([[m.x, M.y, M.z], [M.x, M.y, M.z], [M.x, M.y, m.z], [m.x, M.y, m.z]])
  ];
}
