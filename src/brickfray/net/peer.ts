import type { DataConnection, Peer as PeerType, PeerOptions } from 'peerjs';
import type { Channel } from './channel';
import { netConditions } from './channel';

const PREFIX = import.meta.env.DEV ? 'bfxdev2-' : 'bfx2-';
export const PUBLIC_SLOTS = 12;
export const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const FAST_CHANNEL_ID = 9;

export const publicPeerId = (slot: number) => `${PREFIX}pub-${slot}`;
export const privatePeerId = (code: string) => `${PREFIX}${code.toUpperCase()}`;

export function randomCode(length = 5) {
  let code = '';
  const bytes = crypto.getRandomValues(new Uint8Array(length));
  for (const b of bytes) code += CODE_ALPHABET[b % CODE_ALPHABET.length];
  return code;
}

export function normalizeCode(input: string) {
  return input.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8);
}

async function peerOptions(): Promise<PeerOptions> {
  const { util } = await import('peerjs');
  return {
    debug: 0,
    config: { iceServers: [...util.defaultConfig.iceServers, { urls: 'stun:stun.cloudflare.com:3478' }] }
  };
}

export type PeerFailure = 'taken' | 'network' | 'signaling' | 'unavailable' | 'unsupported';

/** The public PeerJS server sometimes stalls or drops the socket; a stalled claim must not spin forever. */
const SIGNAL_TIMEOUT_MS = 8000;
const SIGNAL_RETRY_DELAYS_MS = [1000, 2500];
/** No new attempt starts after this long, so a stalled server fails in under ~20 s rather than ~30. */
const SIGNAL_RETRY_WINDOW_MS = 10_000;
const SIGNALING_ERRORS = new Set(['network', 'server-error', 'socket-error', 'socket-closed', 'disconnected', 'ssl-unavailable']);

/** The last PeerJS failure, for the failure report. */
export let lastPeerError: { type: string; attempts: number; ms: number } | null = null;

async function openOnce(id: string | undefined, attempt: number): Promise<PeerType> {
  const { Peer } = await import('peerjs');
  const options = await peerOptions();
  const started = performance.now();
  return new Promise((resolve, reject) => {
    const peer = id ? new Peer(id, options) : new Peer(options);
    const fail = (type: string) => {
      clearTimeout(timer);
      peer.off('error', onError);
      peer.destroy();
      lastPeerError = { type, attempts: attempt + 1, ms: Math.round(performance.now() - started) };
      reject(type === 'unavailable-id' ? 'taken' : type === 'browser-incompatible' ? 'unsupported' : type === 'timeout' || SIGNALING_ERRORS.has(type) ? 'signaling' : 'network');
    };
    const onError = (err: { type?: string }) => fail(err.type ?? 'unknown');
    const timer = setTimeout(() => fail('timeout'), SIGNAL_TIMEOUT_MS);
    peer.once('open', () => {
      clearTimeout(timer);
      peer.off('error', onError);
      resolve(peer);
    });
    peer.once('error', onError);
  });
}

/** Open a Peer under `id` (or a random one), retrying while the signaling server is unreachable; rejects with a PeerFailure. */
export async function openPeer(id?: string): Promise<PeerType> {
  const started = performance.now();
  for (let attempt = 0; ; attempt++) {
    try {
      return await openOnce(id, attempt);
    } catch (e) {
      if (e !== 'signaling' || attempt >= SIGNAL_RETRY_DELAYS_MS.length || performance.now() - started > SIGNAL_RETRY_WINDOW_MS) throw e;
      await new Promise((r) => setTimeout(r, SIGNAL_RETRY_DELAYS_MS[attempt]));
    }
  }
}

/** Connect to a host peer and wrap the link; rejects with 'unavailable' if nobody is there. */
export function connectTo(peer: PeerType, hostId: string, timeoutMs = 8000): Promise<Channel> {
  return new Promise((resolve, reject) => {
    const conn = peer.connect(hostId, { reliable: true, serialization: 'json' });
    const timer = setTimeout(() => {
      cleanup();
      conn.close();
      reject('unavailable' satisfies PeerFailure);
    }, timeoutMs);
    const onError = (err: { type?: string }) => {
      if (err.type === 'peer-unavailable' && String((err as Error).message ?? '').endsWith(hostId)) {
        cleanup();
        reject('unavailable' satisfies PeerFailure);
      }
    };
    const cleanup = () => {
      clearTimeout(timer);
      peer.off('error', onError);
    };
    peer.on('error', onError);
    conn.once('open', () => {
      cleanup();
      resolve(wrapConnection(conn));
    });
    conn.once('error', () => {
      cleanup();
      reject('network' satisfies PeerFailure);
    });
  });
}

/**
 * PeerJS gives one ordered reliable channel. Snapshots and inputs want a lossy,
 * unordered lane, so both sides add a pre-negotiated RTCDataChannel on the same
 * RTCPeerConnection; until it opens, binary rides the reliable channel.
 */
export function wrapConnection(conn: DataConnection): Channel {
  let fast: RTCDataChannel | null = null;
  try {
    fast = conn.peerConnection.createDataChannel('fast', { negotiated: true, id: FAST_CHANNEL_ID, ordered: false, maxRetransmits: 0 });
    fast.binaryType = 'arraybuffer';
  } catch {
    fast = null;
  }
  const channel: Channel = {
    onReliable: null,
    onFast: null,
    onClose: null,
    sendReliable(message) {
      later(() => conn.open && conn.send(message), false);
    },
    sendFast(data) {
      later(() => {
        if (fast?.readyState === 'open') {
          if (fast.bufferedAmount < 256 * 1024) fast.send(data);
        } else if (conn.open) {
          conn.send({ t: '#', d: Array.from(new Uint8Array(data)) });
        }
      }, true);
    },
    close() {
      conn.close();
    }
  };
  if (fast) fast.onmessage = (e) => channel.onFast?.(e.data as ArrayBuffer);
  conn.on('data', (data) => {
    const message = data as { t?: string; d?: number[] };
    if (message?.t === '#' && Array.isArray(message.d)) channel.onFast?.(new Uint8Array(message.d).buffer);
    else channel.onReliable?.(data);
  });
  let closed = false;
  const close = () => {
    if (closed) return;
    closed = true;
    channel.onClose?.();
  };
  conn.on('close', close);
  conn.on('error', close);
  conn.peerConnection?.addEventListener('connectionstatechange', () => {
    const state = conn.peerConnection?.connectionState;
    if (state === 'failed' || state === 'closed') close();
  });
  return channel;
}

/** Simulated latency/loss also applies to real links when the dev panel sets it. */
function later(fn: () => void, lossy: boolean) {
  const { latency, jitter, loss } = netConditions;
  if (latency === 0 && jitter === 0 && loss === 0) return fn();
  if (lossy && Math.random() < loss) return;
  setTimeout(fn, latency / 2 + (lossy ? Math.random() * jitter : 0));
}
