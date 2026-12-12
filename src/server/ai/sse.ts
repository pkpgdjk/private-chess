import 'server-only';

import { toCoachErrorResponse } from '@/server/ai/errors';

function encodeSseEvent(event: string, data: unknown): Uint8Array {
  return new TextEncoder().encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
}

export async function createCoachSseResponse<T extends { type: string }>(
  iterator: AsyncIterator<T>,
): Promise<Response> {
  // Pull the first item before starting the stream so config/auth/rate-limit errors return real HTTP status codes.
  const first = await iterator.next();

  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      try {
        if (!first.done) {
          controller.enqueue(encodeSseEvent(first.value.type, first.value));
        }

        while (true) {
          const next = await iterator.next();
          if (next.done) {
            break;
          }
          controller.enqueue(encodeSseEvent(next.value.type, next.value));
        }
      } catch (error) {
        const mapped = toCoachErrorResponse(error);
        controller.enqueue(encodeSseEvent('error', mapped.body));
      } finally {
        controller.close();
      }
    },
    async cancel() {
      await iterator.return?.();
    },
  });

  return new Response(stream, {
    status: 200,
    headers: {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      'X-Accel-Buffering': 'no',
    },
  });
}
