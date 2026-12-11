export const tables = {
  users: 'users',
  sessions: 'sessions',
  userSettings: 'user_settings',
  games: 'games',
  activeGames: 'active_games',
  coachMemory: 'coach_memory',
} as const;

export const collections = tables;

export type TableName = keyof typeof tables;
export type CollectionName = TableName;
