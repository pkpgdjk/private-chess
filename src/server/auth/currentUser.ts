import { hashSessionToken, readSessionCookie } from '@/server/auth/session';
import { withDb } from '@/server/db/client';

export type CurrentUser = {
  id: string;
  username: string;
};

type CurrentUserRow = {
  id: string;
  username: string;
};

export async function getCurrentUser(): Promise<CurrentUser | null> {
  const token = await readSessionCookie();

  if (!token) {
    return null;
  }

  const tokenHash = await hashSessionToken(token);

  return withDb(async (db) => {
    const row = await db
      .prepare(
        `SELECT u.id, u.username
         FROM sessions s
         INNER JOIN users u ON u.id = s.user_id
         WHERE s.token_hash = ? AND s.expires_at > ? AND u.disabled = 0
         LIMIT 1`,
      )
      .bind(tokenHash, Date.now())
      .first<CurrentUserRow>();

    if (!row) {
      return null;
    }

    return {
      id: row.id,
      username: row.username,
    };
  });
}

export async function requireCurrentUser(): Promise<CurrentUser> {
  const user = await getCurrentUser();

  if (!user) {
    throw new Response('Unauthorized', { status: 401 });
  }

  return user;
}
