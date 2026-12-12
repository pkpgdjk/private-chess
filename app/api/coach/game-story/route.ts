import { NextResponse } from 'next/server';

import { requireCurrentUser } from '@/server/auth/currentUser';
import { toCoachErrorResponse } from '@/server/ai/errors';
import { analyzeGameServer } from '@/server/ai/providers';
import { withDb } from '@/server/db/client';
import { coachMemoryRepository } from '@/server/repositories/coachMemory';
import { settingsRepository } from '@/server/repositories/settings';
import { gameStoryPayloadSchema, parseJsonPayload } from '@/server/validation/coach';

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

  const parsedPayload = parseJsonPayload(gameStoryPayloadSchema, await readJson(request));

  if (!parsedPayload.success) {
    return NextResponse.json({ error: 'Invalid coach game story payload' }, { status: 400 });
  }

  try {
    const [apiKey, coachMemory] = await withDb((db) =>
      Promise.all([
        settingsRepository(db).getProviderApiKey(user.id, parsedPayload.data.provider),
        coachMemoryRepository(db).list(user.id).catch(() => []),
      ]),
    );
    const coachMemoryNotes = coachMemory
      .slice(0, 3)
      .map((entry) => `${entry.label} (${entry.count}x): ${entry.detail}`);
    const result = await analyzeGameServer({
      ...parsedPayload.data,
      apiKey,
      ...(coachMemoryNotes.length > 0 ? { coachMemoryNotes } : {}),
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
