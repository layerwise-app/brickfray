import { afterEach, describe, expect, it, vi } from 'vitest';

// Each new Peer plays the next scripted outcome: an 'open', an error type, or silence (a stalled server).
const script: Array<'open' | 'silent' | string> = [];
let created = 0;

vi.mock('peerjs', () => {
  class Peer {
    private handlers = new Map<string, (arg?: unknown) => void>();
    destroyed = false;
    constructor() {
      created++;
      const outcome = script.shift() ?? 'silent';
      setTimeout(() => {
        if (outcome === 'open') this.handlers.get('open')?.();
        else if (outcome !== 'silent') this.handlers.get('error')?.({ type: outcome });
      }, 10);
    }
    once(event: string, fn: (arg?: unknown) => void) {
      this.handlers.set(event, fn);
    }
    off(event: string) {
      this.handlers.delete(event);
    }
    destroy() {
      this.destroyed = true;
    }
  }
  return { Peer, util: { defaultConfig: { iceServers: [] } } };
});

const { openPeer } = await import('./peer');

afterEach(() => {
  script.length = 0;
  created = 0;
  vi.useRealTimers();
});

describe('openPeer', () => {
  it('retries a dropped signaling socket and then opens', async () => {
    script.push('socket-error', 'server-error', 'open');
    vi.useFakeTimers();
    const opening = openPeer('id');
    await vi.runAllTimersAsync();
    await expect(opening).resolves.toBeTruthy();
    expect(created).toBe(3);
  });

  it('gives up on a stalled server with a signaling failure instead of waiting forever', async () => {
    vi.useFakeTimers();
    const opening = openPeer('id');
    const result = expect(opening).rejects.toBe('signaling');
    await vi.runAllTimersAsync();
    await result;
    expect(created).toBe(2);
  });

  it('reports a taken id at once, without retrying', async () => {
    script.push('unavailable-id');
    await expect(openPeer('id')).rejects.toBe('taken');
    expect(created).toBe(1);
  });
});
