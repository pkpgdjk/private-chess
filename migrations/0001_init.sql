CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  username TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  disabled INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  last_login_at TEXT
);

CREATE UNIQUE INDEX IF NOT EXISTS users_username_unique ON users(username);
CREATE INDEX IF NOT EXISTS users_disabled ON users(disabled);

CREATE TABLE IF NOT EXISTS sessions (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_hash TEXT NOT NULL UNIQUE,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  expires_at INTEGER NOT NULL
);

CREATE UNIQUE INDEX IF NOT EXISTS sessions_token_hash_unique ON sessions(token_hash);
CREATE INDEX IF NOT EXISTS sessions_user ON sessions(user_id);
CREATE INDEX IF NOT EXISTS sessions_expires_at ON sessions(expires_at);

CREATE TABLE IF NOT EXISTS user_settings (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL UNIQUE REFERENCES users(id) ON DELETE CASCADE,
  settings_json TEXT NOT NULL,
  encrypted_anthropic_key TEXT,
  encrypted_openai_key TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE UNIQUE INDEX IF NOT EXISTS user_settings_user_unique ON user_settings(user_id);

CREATE TABLE IF NOT EXISTS games (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  legacy_local_id TEXT,
  date INTEGER NOT NULL,
  pgn TEXT NOT NULL,
  result TEXT NOT NULL,
  player_color TEXT NOT NULL,
  bot_strength INTEGER NOT NULL,
  coach_messages TEXT NOT NULL,
  move_history_json TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS games_user_date_desc ON games(user_id, date DESC);
CREATE UNIQUE INDEX IF NOT EXISTS games_user_legacy_local_id_unique
  ON games(user_id, legacy_local_id)
  WHERE legacy_local_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS active_games (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL UNIQUE REFERENCES users(id) ON DELETE CASCADE,
  history_json TEXT NOT NULL,
  player_color TEXT NOT NULL,
  current_move_index INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE UNIQUE INDEX IF NOT EXISTS active_games_user_unique ON active_games(user_id);

CREATE TABLE IF NOT EXISTS coach_memory (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  memory_key TEXT NOT NULL,
  label TEXT NOT NULL,
  detail TEXT NOT NULL,
  severity TEXT NOT NULL,
  count INTEGER NOT NULL,
  last_seen INTEGER NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE UNIQUE INDEX IF NOT EXISTS coach_memory_user_key_unique ON coach_memory(user_id, memory_key);
CREATE INDEX IF NOT EXISTS coach_memory_user_rank ON coach_memory(user_id, count DESC, last_seen DESC);
