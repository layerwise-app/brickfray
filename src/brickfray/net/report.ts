import { onCrazyGames } from '../platform';
import { lastPeerError } from './peer';

/**
 * Sends why connecting failed to the app's own logs, so failures players hit can be traced.
 * Only connect-phase failures (something was busy); never names or ids. The CrazyGames build has no server to send to.
 */
export function reportNetFailure(stage: string | null, error: string, cause: unknown) {
  if (!stage || onCrazyGames || typeof navigator === 'undefined' || !navigator.sendBeacon) return;
  const body = JSON.stringify({
    stage,
    error,
    cause: typeof cause === 'string' ? cause : cause instanceof Error ? cause.name : typeof cause,
    peer: lastPeerError,
    online: navigator.onLine,
    connection: (navigator as Navigator & { connection?: { effectiveType?: string } }).connection?.effectiveType ?? null
  });
  try {
    navigator.sendBeacon('/api/net-log', new Blob([body], { type: 'application/json' }));
  } catch {
    // Reporting is best effort; the player already sees the error banner.
  }
}
