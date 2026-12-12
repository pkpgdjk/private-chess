import { redirect } from 'next/navigation';

import { getCurrentUser } from '@/server/auth/currentUser';

import { PlayClient } from './PlayClient';

type PlayPageProps = {
  searchParams: Promise<{
    new?: string | string[];
    fen?: string | string[];
    color?: string | string[];
  }>;
};

function firstQueryValue(value: string | string[] | undefined): string | undefined {
  if (!value) {
    return undefined;
  }
  return Array.isArray(value) ? value[0] : value;
}

export default async function PlayPage({ searchParams }: PlayPageProps) {
  const user = await getCurrentUser();

  if (!user) {
    redirect('/login');
  }

  const resolvedSearchParams = await searchParams;
  const newParam = resolvedSearchParams.new;
  const newGameRequested = Array.isArray(newParam)
    ? newParam.includes('1')
    : newParam === '1';
  const initialFen = firstQueryValue(resolvedSearchParams.fen);
  const rawColor = firstQueryValue(resolvedSearchParams.color);
  const initialColor = rawColor === 'w' || rawColor === 'b' ? rawColor : undefined;

  return (
    <PlayClient
      initialColor={initialColor}
      initialFen={initialFen}
      newGameRequested={newGameRequested}
      username={user.username}
    />
  );
}
