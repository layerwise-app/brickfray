import { createFileRoute } from '@tanstack/react-router';

const MAX_BYTES = 2048;
const str = (v: unknown, max = 40) => (typeof v === 'string' ? v.slice(0, max) : null);

// Connect failures from players' browsers, written to the Worker log; nothing is stored.
export const Route = createFileRoute('/api/net-log')({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const text = await request.text();
        if (text.length > MAX_BYTES) return new Response(null, { status: 413 });
        let data: Record<string, unknown>;
        try {
          data = JSON.parse(text) as Record<string, unknown>;
        } catch {
          return new Response(null, { status: 400 });
        }
        const peer = data.peer && typeof data.peer === 'object' ? (data.peer as Record<string, unknown>) : null;
        const cf = (request as Request & { cf?: { country?: string; asOrganization?: string } }).cf;
        console.log(
          JSON.stringify({
            event: 'net_failure',
            stage: str(data.stage),
            error: str(data.error),
            cause: str(data.cause),
            peerError: str(peer?.type),
            attempts: typeof peer?.attempts === 'number' ? peer.attempts : null,
            ms: typeof peer?.ms === 'number' ? peer.ms : null,
            online: data.online === true,
            connection: str(data.connection, 10),
            country: cf?.country ?? null,
            network: str(cf?.asOrganization, 60),
            ua: str(request.headers.get('user-agent'), 160)
          })
        );
        return new Response(null, { status: 204 });
      }
    }
  }
});
