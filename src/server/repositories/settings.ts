import { defaultSettings } from '@/constants/settings';
import { decryptApiKey, encryptApiKey } from '@/server/crypto/apiKeys';
import type { D1Database } from '@/server/db/types';
import type { SettingsPatch } from '@/server/validation/settings';
import type { Settings } from '@/types/chess';

type EncryptedApiKeys = {
  anthropic?: string | null;
  openai?: string | null;
};

type StoredSettings = Omit<Settings, 'hasAnthropicKey' | 'hasOpenAIKey'>;

type UserSettingsRow = {
  settings_json: string;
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

function withApiKeyStatus(
  settings?: Partial<Settings>,
  encryptedApiKeys?: EncryptedApiKeys,
): Settings {
  return {
    ...withDefaults(settings),
    hasAnthropicKey: Boolean(encryptedApiKeys?.anthropic),
    hasOpenAIKey: Boolean(encryptedApiKeys?.openai),
  };
}

function splitSettingsPatch(patch: SettingsPatch) {
  const { anthropicApiKey, openaiApiKey, ...settingsPatch } = patch;

  return {
    anthropicApiKey,
    openaiApiKey,
    settingsPatch,
  };
}

function toStoredSettings(settings: Settings): StoredSettings {
  const {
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
        `SELECT settings_json, encrypted_anthropic_key, encrypted_openai_key
         FROM user_settings
         WHERE user_id = ?
         LIMIT 1`,
      )
      .bind(userId)
      .first<UserSettingsRow>();

    if (row) {
      return withApiKeyStatus(parseStoredSettings(row.settings_json), {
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
        `SELECT settings_json, encrypted_anthropic_key, encrypted_openai_key
         FROM user_settings
         WHERE user_id = ?
         LIMIT 1`,
      )
      .bind(userId)
      .first<UserSettingsRow>();

    const existingSettings = parseStoredSettings(existingRow?.settings_json);
    const { anthropicApiKey, openaiApiKey, settingsPatch } =
      splitSettingsPatch(patch);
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
           encrypted_anthropic_key,
           encrypted_openai_key,
           created_at,
           updated_at
         )
         VALUES (?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(user_id) DO UPDATE SET
           settings_json = excluded.settings_json,
           encrypted_anthropic_key = COALESCE(excluded.encrypted_anthropic_key, user_settings.encrypted_anthropic_key),
           encrypted_openai_key = COALESCE(excluded.encrypted_openai_key, user_settings.encrypted_openai_key),
           updated_at = excluded.updated_at`,
      )
      .bind(
        globalThis.crypto.randomUUID(),
        userId,
        JSON.stringify(toStoredSettings(settings)),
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
        `SELECT encrypted_anthropic_key, encrypted_openai_key
         FROM user_settings
         WHERE user_id = ?
         LIMIT 1`,
      )
      .bind(userId)
      .first<Pick<UserSettingsRow, 'encrypted_anthropic_key' | 'encrypted_openai_key'>>();

    const encrypted =
      provider === 'anthropic'
        ? row?.encrypted_anthropic_key
        : row?.encrypted_openai_key;

    return decryptApiKey(encrypted);
  }

  return {
    getForUser,
    getProviderApiKey,
    patchForUser,
  };
}
