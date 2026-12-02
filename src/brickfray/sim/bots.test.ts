import { describe, expect, it } from 'vitest';
import { MAPS } from '../world';
import { TICK } from './constants';
import { Match } from './match';
import { BUTTON } from './types';

const ALL_MAPS = ['plaza', 'fortress', 'docks', 'temple'] as const;

describe.each(ALL_MAPS)('snapbots on %s', (id) => {
  it('find a player they can hear, open fire and never walk into the kill zone', () => {
    const match = new Match(MAPS[id].layout(), { mode: 'solo', map: id, minutes: 0, seats: 0, difficulty: 'normal' }, 7919);
    const me = match.addHuman('Me', 'vega');
    match.start();
    me.protectedUntil = Infinity;
    let shots = 0;
    let fell = 0;
    let seq = 0;
    for (let t = 0; t < 60; t += TICK) {
      // A shot into the air every two seconds: bots know of a player only by what they see and hear.
      const fire = seq % 120 === 0 ? BUTTON.fire : 0;
      // Firing ends spawn protection; this player is only bait.
      me.protectedUntil = Infinity;
      match.sim.applyCommand(me.id, { seq: ++seq, forward: 0, right: 0, yaw: me.yaw, pitch: 1.2, buttons: fire, slot: 0, viewTime: match.time, life: me.life });
      match.tick(TICK);
      const { events, traces } = match.sim.drain();
      shots += traces.filter((s) => s.shooter !== me.id).length;
      fell += events.filter((e) => e.type === 'kill' && e.killer === e.victim).length;
    }
    const far = [...match.sim.players.values()].filter((p) => p.bot && p.alive && Math.hypot(p.move.x - me.move.x, p.move.z - me.move.z) > 30);
    expect(fell).toBe(0);
    expect(shots).toBeGreaterThan(20);
    expect(far).toEqual([]);
  });
});

describe('a late Plaza wave', () => {
  it('never walks at the player nose to tail', () => {
    let lined = 0;
    let ticks = 0;
    for (const seed of [1, 2]) {
      const match = new Match(MAPS.plaza.layout(), { mode: 'solo', map: 'plaza', minutes: 0, seats: 0, difficulty: 'normal' }, seed);
      const me = match.addHuman('Me', 'vega');
      match.start();
      match.state.wave = 7;
      for (let t = 0; t < 150; t += TICK) {
        me.protectedUntil = Infinity;
        me.health = me.maxHealth;
        match.tick(TICK);
        match.sim.drain();
        ticks++;
        const moving = [...match.sim.players.values()].filter((p) => p.bot && p.alive && Math.hypot(p.move.vx, p.move.vz) > 1.5);
        // Each walker's leader: a bot 0.7–3.5 m ahead on its line, going the same way.
        const leader = new Map<number, number>();
        for (const f of moving) {
          const s = Math.hypot(f.move.vx, f.move.vz);
          const [hx, hz] = [f.move.vx / s, f.move.vz / s];
          const l = moving.find((o) => {
            const [dx, dz] = [o.move.x - f.move.x, o.move.z - f.move.z];
            const along = dx * hx + dz * hz;
            return o !== f && along > 0.7 && along < 3.5 && Math.abs(dx * hz - dz * hx) < 0.5 && (o.move.vx * hx + o.move.vz * hz) / Math.hypot(o.move.vx, o.move.vz) > 0.9;
          });
          if (l) leader.set(f.id, l.id);
        }
        // Three in a row: a leader that walks behind a leader of its own.
        if ([...leader.values()].some((id) => leader.has(id))) lined++;
      }
    }
    expect(lined / ticks).toBeLessThan(0.02);
  });
});

/** Seconds a bot may stay within a metre of one spot, alive and out of contact with any enemy. */
const STILL = 5;

describe.each(ALL_MAPS)('team bots on %s', (id) => {
  it('never stand idle, respawned or not', () => {
    const match = new Match(MAPS[id].layout(), { mode: 'tdm', map: id, minutes: 30, seats: 10, difficulty: 'normal' }, 1);
    match.start();
    const brains = (match.bots as unknown as { brains: Map<number, { target: number; lostFor: number; post: { on: number } | null }> }).brains;
    const trail = new Map<number, { t: number; x: number; y: number; z: number; contact: boolean }[]>();
    const idle: string[] = [];
    let deaths = 0;
    for (let step = 0; step < 240 / TICK; step++) {
      // Nobody reaches the score limit: the match keeps playing, so bots keep dying and respawning.
      match.state.teamScore = [0, 0];
      match.tick(TICK);
      deaths += match.sim.drain().events.filter((e) => e.type === 'kill').length;
      if (step % 15 !== 0) continue;
      for (const p of match.sim.players.values()) {
        if (!p.alive) {
          trail.delete(p.id);
          continue;
        }
        const brain = brains.get(p.id)!;
        // A fight round a corner flickers in and out of sight; holding ground in one is deliberate, as is a long gun
        // holding a high post (it comes down after a while).
        const contact = (brain.target !== 0 && brain.lostFor <= 1) || (brain.post?.on ?? -1) >= 0;
        const h = trail.get(p.id) ?? [];
        h.push({ t: match.time, x: p.move.x, y: p.move.y, z: p.move.z, contact });
        while (h[0]!.t < match.time - STILL) h.shift();
        trail.set(p.id, h);
        if (match.time - h[0]!.t < STILL - 0.3) continue;
        const span = Math.max(...h.map((q) => Math.hypot(q.x - p.move.x, (q.y - p.move.y) * 0.5, q.z - p.move.z)));
        if (span >= 1 || h.filter((q) => q.contact).length * 2 > h.length) continue;
        idle.push(`${p.name} at ${p.move.x.toFixed(1)},${p.move.y.toFixed(1)},${p.move.z.toFixed(1)} t=${match.time.toFixed(0)}`);
        h.length = 0;
      }
    }
    expect(deaths).toBeGreaterThan(20);
    expect(idle).toEqual([]);
  });
});
