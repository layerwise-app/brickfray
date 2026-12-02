import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { CharacterId } from '../characters/types';
import type { MapLayout } from '../world/types';

const layout: MapLayout = {
  id: 'plaza',
  bounds: { min: [-30, -2, -30], max: [30, 10, 30] },
  colliders: [{ min: [-30, -1, -30], max: [30, 0, 30], surface: 'plastic' }],
  spawns: Array.from({ length: 16 }, (_, i) => ({ position: [Math.cos(i) * 10, 0, Math.sin(i) * 10] as [number, number, number], yaw: 0, team: (i % 2) as 0 | 1 })),
  waypoints: [],
  killY: -5
};

vi.mock('../world', () => ({ MAPS: { plaza: { layout: () => layout } } }));

const { HostSession } = await import('./host-session');
const { ClientSession } = await import('./client-session');

const wait = (ms: number) => vi.advanceTimersByTimeAsync(ms);

beforeAll(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'performance'] });
});
afterAll(() => {
  vi.useRealTimers();
});

describe('hero picked in the room', () => {
  it('reaches every seat and is the hero each player spawns as', async () => {
    const host = new HostSession('solo', 'Host', { mode: 'ffa', map: 'plaza', minutes: 5, seats: 4, difficulty: 'normal' });
    await host.open();
    const own = new ClientSession(host.localChannel(), 'Host', 'rivet', 'token-a');
    const guest = new ClientSession(host.localChannel(), 'Guest', 'vega', 'token-b');
    await wait(150);

    guest.setCharacter('nova');
    own.setCharacter('moss');
    await wait(150);
    const seen = (session: InstanceType<typeof ClientSession>) => Object.fromEntries(session.lobby!.players.map((p) => [p.name, p.character]));
    expect(seen(own)).toEqual({ Host: 'moss', Guest: 'nova' });
    expect(seen(guest)).toEqual({ Host: 'moss', Guest: 'nova' });

    // Not a hero: the host keeps the last real pick.
    guest.setCharacter('bogus' as CharacterId);
    await wait(150);
    expect(seen(own).Guest).toBe('nova');

    host.start();
    await wait(300);
    expect(host.match!.sim.players.get(guest.you)!.character).toBe('nova');
    expect(host.match!.sim.players.get(own.you)!.character).toBe('moss');
    expect(guest.roster.get(guest.you)!.character).toBe('nova');
    expect(guest.roster.get(own.you)!.character).toBe('moss');

    host.close();
    own.dispose();
    guest.dispose();
  });
});
