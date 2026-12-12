import { NextResponse } from 'next/server';

import { requireCurrentUser } from '@/server/auth/currentUser';
import { toCoachErrorResponse } from '@/server/ai/errors';
import { askFollowUpServer, streamFollowUpServer } from '@/server/ai/providers';
import { createCoachSseResponse } from '@/server/ai/sse';
import { withDb } from '@/server/db/client';
import { settingsRepository } from '@/server/repositories/settings';
import { followUpPayloadSchema, parseJsonPayload } from '@/server/validation/coach';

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

  const parsedPayload = parseJsonPayload(followUpPayloadSchema, await readJson(request));

  if (!parsedPayload.success) {
    return NextResponse.json({ error: 'Invalid coach follow-up payload' }, { status: 400 });
  }

  const wantsStream = request.headers.get('accept')?.includes('text/event-stream') ?? false;

  try {
    const apiKey = await withDb((db) =>
      settingsRepository(db).getProviderApiKey(
        user.id,
        parsedPayload.data.provider,
      ),
    );

    if (wantsStream) {
      const iterator = streamFollowUpServer({
        ...parsedPayload.data,
        apiKey,
      });
      return await createCoachSseResponse(iterator);
    }

    const result = await askFollowUpServer({
      ...parsedPayload.data,
      apiKey,
    });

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
