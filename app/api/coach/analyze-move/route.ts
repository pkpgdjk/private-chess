import { NextResponse } from 'next/server';

import { requireCurrentUser } from '@/server/auth/currentUser';
import { toCoachErrorResponse } from '@/server/ai/errors';
import { analyzeMoveServer, streamMoveServer } from '@/server/ai/providers';
import { createCoachSseResponse } from '@/server/ai/sse';
import { withDb } from '@/server/db/client';
import { coachMemoryRepository } from '@/server/repositories/coachMemory';
import { settingsRepository } from '@/server/repositories/settings';
import { analyzeMovePayloadSchema, parseJsonPayload } from '@/server/validation/coach';

export async function POST(request: Request) {
  let user;

  try {
    user = await requireCurrentUser();
  } catch (error) {
    if (error instanceof Response) {
      return error;
    }
    throw error;
  }

  const parsedPayload = parseJsonPayload(analyzeMovePayloadSchema, await readJson(request));

  if (!parsedPayload.success) {
    return NextResponse.json({ error: 'Invalid coach analyze payload' }, { status: 400 });
  }

  const wantsStream = request.headers.get('accept')?.includes('text/event-stream') ?? false;

  try {
    const [apiKey, coachMemory] = await withDb((db) =>
      Promise.all([
        settingsRepository(db).getProviderApiKey(user.id, parsedPayload.data.coachProvider),
        coachMemoryRepository(db).list(user.id).catch(() => []),
      ]),
    );

    const coachMemoryNotes = coachMemory
      .slice(0, 3)
      .map((entry) => `${entry.label} (${entry.count}x): ${entry.detail}`);
    const payloadWithMemory =
      coachMemoryNotes.length > 0
        ? { ...parsedPayload.data, coachMemoryNotes }
        : parsedPayload.data;

    if (wantsStream) {
      const iterator = streamMoveServer(payloadWithMemory, apiKey);
      return await createCoachSseResponse(iterator);
    }

    const result = await analyzeMoveServer(payloadWithMemory, apiKey);
    return NextResponse.json({ result });
  } catch (error) {
    const response = toCoachErrorResponse(error);
    return NextResponse.json(response.body, { status: response.status });
  }
}

async function readJson(request: Request): Promise<unknown> {
  try {
    return await request.json();
  } catch {
    return undefined;
  }
}
