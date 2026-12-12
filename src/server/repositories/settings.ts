import { defaultSettings } from '@/constants/settings';
import { decryptApiKey, encryptApiKey } from '@/server/crypto/apiKeys';
import type { D1Database } from '@/server/db/types';
import type { SettingsPatch } from '@/server/validation/settings';
import type { Settings } from '@/types/chess';

type EncryptedApiKeys = {
  gemini?: string | null;
  anthropic?: string | null;
  openai?: string | null;
};

type StoredSettings = Omit<Settings, 'hasGeminiKey' | 'hasAnthropicKey' | 'hasOpenAIKey'>;

type UserSettingsRow = {
  settings_json: string;
  encrypted_gemini_key: string | null;
  encrypted_anthropic_key: string | null;
  encrypted_openai_key: string | null;
};

function parseStoredSettings(
  settingsJson: string | undefined,
): Partial<Settings> {
  if (!settingsJson) {
    return {};
  }

  try {
    const parsed = JSON.parse(settingsJson);
    return parsed && typeof parsed === 'object'
      ? (parsed as Partial<Settings>)
      : {};
  } catch {
    return {};
  }
}

function withDefaults(settings?: Partial<Settings>): Settings {
  return {
    ...defaultSettings,
    ...settings,
  };
}

const DEV_FALLBACK_ENV_KEYS: Record<keyof EncryptedApiKeys, string> = {
  gemini: 'LOCAL_GEMINI_API_KEY',
  anthropic: 'LOCAL_ANTHROPIC_API_KEY',
  openai: 'LOCAL_OPENAI_API_KEY',
};

function getDevFallbackApiKey(provider: keyof EncryptedApiKeys): string | null {
  if (process.env.NODE_ENV === 'production') {
    return null;
  }

  const raw = process.env[DEV_FALLBACK_ENV_KEYS[provider]];
  const trimmed = typeof raw === 'string' ? raw.trim() : '';
  return trimmed || null;
}

function withApiKeyStatus(
  settings?: Partial<Settings>,
  encryptedApiKeys?: EncryptedApiKeys,
): Settings {
  return {
    ...withDefaults(settings),
    hasGeminiKey: Boolean(encryptedApiKeys?.gemini) || Boolean(getDevFallbackApiKey('gemini')),
    hasAnthropicKey: Boolean(encryptedApiKeys?.anthropic) || Boolean(getDevFallbackApiKey('anthropic')),
    hasOpenAIKey: Boolean(encryptedApiKeys?.openai) || Boolean(getDevFallbackApiKey('openai')),
  };
}

function splitSettingsPatch(patch: SettingsPatch) {
  const { geminiApiKey, anthropicApiKey, openaiApiKey, ...settingsPatch } = patch;

  return {
    geminiApiKey,
    anthropicApiKey,
    openaiApiKey,
    settingsPatch,
  };
}

function toStoredSettings(settings: Settings): StoredSettings {
  const {
    hasGeminiKey: _hasGeminiKey,
    hasAnthropicKey: _hasAnthropicKey,
    hasOpenAIKey: _hasOpenAIKey,
    ...storedSettings
  } = settings;

  return storedSettings;
}

export function settingsRepository(db: D1Database) {
  async function getForUser(userId: string): Promise<Settings> {
    const row = await db
      .prepare(
        `SELECT settings_json, encrypted_gemini_key, encrypted_anthropic_key, encrypted_openai_key
         FROM user_settings
         WHERE user_id = ?
         LIMIT 1`,
      )
      .bind(userId)
      .first<UserSettingsRow>();

    if (row) {
      return withApiKeyStatus(parseStoredSettings(row.settings_json), {
        gemini: row.encrypted_gemini_key,
        anthropic: row.encrypted_anthropic_key,
        openai: row.encrypted_openai_key,
      });
    }

    return withApiKeyStatus();
  }

  async function patchForUser(
    userId: string,
    patch: SettingsPatch,
  ): Promise<Settings> {
    const existingRow = await db
      .prepare(
        `SELECT settings_json, encrypted_gemini_key, encrypted_anthropic_key, encrypted_openai_key
         FROM user_settings
         WHERE user_id = ?
         LIMIT 1`,
      )
      .bind(userId)
      .first<UserSettingsRow>();

    const existingSettings = parseStoredSettings(existingRow?.settings_json);
    const { geminiApiKey, anthropicApiKey, openaiApiKey, settingsPatch } =
      splitSettingsPatch(patch);
    const encryptedGeminiKey =
      (await encryptApiKey(geminiApiKey)) ??
      existingRow?.encrypted_gemini_key ??
      null;
    const encryptedAnthropicKey =
      (await encryptApiKey(anthropicApiKey)) ??
      existingRow?.encrypted_anthropic_key ??
      null;
    const encryptedOpenAIKey =
      (await encryptApiKey(openaiApiKey)) ??
      existingRow?.encrypted_openai_key ??
      null;

    const settings = withApiKeyStatus(
      {
        ...existingSettings,
        ...settingsPatch,
      },
      {
        gemini: encryptedGeminiKey,
        anthropic: encryptedAnthropicKey,
        openai: encryptedOpenAIKey,
      },
    );

    const nowIso = new Date().toISOString();

    await db
      .prepare(
        `INSERT INTO user_settings (
           id,
           user_id,
           settings_json,
           encrypted_gemini_key,
           encrypted_anthropic_key,
           encrypted_openai_key,
           created_at,
           updated_at
         )
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(user_id) DO UPDATE SET
           settings_json = excluded.settings_json,
           encrypted_gemini_key = COALESCE(excluded.encrypted_gemini_key, user_settings.encrypted_gemini_key),
           encrypted_anthropic_key = COALESCE(excluded.encrypted_anthropic_key, user_settings.encrypted_anthropic_key),
           encrypted_openai_key = COALESCE(excluded.encrypted_openai_key, user_settings.encrypted_openai_key),
           updated_at = excluded.updated_at`,
      )
      .bind(
        globalThis.crypto.randomUUID(),
        userId,
        JSON.stringify(toStoredSettings(settings)),
        encryptedGeminiKey,
        encryptedAnthropicKey,
        encryptedOpenAIKey,
        nowIso,
        nowIso,
      )
      .run();

    return settings;
  }

  async function getProviderApiKey(
    userId: string,
    provider: keyof EncryptedApiKeys,
  ): Promise<string | null> {
    const row = await db
      .prepare(
        `SELECT encrypted_gemini_key, encrypted_anthropic_key, encrypted_openai_key
         FROM user_settings
         WHERE user_id = ?
         LIMIT 1`,
      )
      .bind(userId)
      .first<
        Pick<
          UserSettingsRow,
          'encrypted_gemini_key' | 'encrypted_anthropic_key' | 'encrypted_openai_key'
        >
      >();

    const encrypted =
      provider === 'gemini'
        ? row?.encrypted_gemini_key
        : provider === 'anthropic'
          ? row?.encrypted_anthropic_key
          : row?.encrypted_openai_key;

    return (await decryptApiKey(encrypted)) ?? getDevFallbackApiKey(provider);
  }

  return {
    getForUser,
    getProviderApiKey,
    patchForUser,
  };
}
