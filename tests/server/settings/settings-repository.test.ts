import { afterEach, describe, expect, it } from 'vitest';

import { settingsRepository } from '@/server/repositories/settings';
import { usersRepository } from '@/server/repositories/users';

import { createTestD1Database, type TestD1Database } from '../helpers/sqliteD1';

describe('settingsRepository API key storage', () => {
  let db: TestD1Database | null = null;

  afterEach(() => {
    db?.close();
    db = null;
  });

  it('stores provider API keys encrypted and returns only saved-key status', async () => {
    db = createTestD1Database();
    const user = await usersRepository(db).createUser('fischer', 'hash-123');
    const repo = settingsRepository(db);

    const updated = await repo.patchForUser(user.id, {
      geminiApiKey: 'AIza-user-gemini',
      openaiApiKey: 'sk-user-openai',
      coachLanguage: 'th',
    });

    expect(updated.hasGeminiKey).toBe(true);
    expect(updated.hasOpenAIKey).toBe(true);
    expect(updated.hasAnthropicKey).toBe(false);
    expect(updated.coachLanguage).toBe('th');
    expect(updated).not.toHaveProperty('geminiApiKey');
    expect(updated).not.toHaveProperty('openaiApiKey');

    const rawRow = db.sqlite
      .prepare(
        'SELECT settings_json, encrypted_gemini_key, encrypted_openai_key, encrypted_anthropic_key FROM user_settings WHERE user_id = ?',
      )
      .get(user.id) as {
      settings_json: string;
      encrypted_gemini_key: string | null;
      encrypted_openai_key: string | null;
      encrypted_anthropic_key: string | null;
    };

    expect(rawRow.encrypted_gemini_key).toBeTruthy();
    expect(rawRow.encrypted_gemini_key).not.toContain('AIza-user-gemini');
    expect(rawRow.encrypted_openai_key).toBeTruthy();
    expect(rawRow.encrypted_openai_key).not.toContain('sk-user-openai');
    expect(rawRow.encrypted_anthropic_key).toBeNull();
    expect(rawRow.settings_json).not.toContain('AIza-user-gemini');
    expect(rawRow.settings_json).not.toContain('sk-user-openai');

    await expect(repo.getProviderApiKey(user.id, 'gemini')).resolves.toBe(
      'AIza-user-gemini',
    );
    await expect(repo.getProviderApiKey(user.id, 'openai')).resolves.toBe(
      'sk-user-openai',
    );
    await expect(
      repo.getProviderApiKey(user.id, 'anthropic'),
    ).resolves.toBeNull();
  });

  it('preserves existing encrypted keys across partial patches', async () => {
    db = createTestD1Database();
    const user = await usersRepository(db).createUser('tal', 'hash-123');
    const repo = settingsRepository(db);

    await repo.patchForUser(user.id, {
      anthropicApiKey: 'sk-ant-user',
      geminiApiKey: 'AIza-tal-gemini',
    });

    const afterPartial = await repo.patchForUser(user.id, {
      botStrength: 15,
    });

    expect(afterPartial.hasGeminiKey).toBe(true);
    expect(afterPartial.hasAnthropicKey).toBe(true);
    expect(afterPartial.hasOpenAIKey).toBe(false);
    expect(afterPartial.botStrength).toBe(15);
    expect(afterPartial).not.toHaveProperty('geminiApiKey');
    expect(afterPartial).not.toHaveProperty('anthropicApiKey');

    const fetched = await repo.getForUser(user.id);
    expect(fetched.hasGeminiKey).toBe(true);
    expect(fetched.hasAnthropicKey).toBe(true);
    expect(fetched.botStrength).toBe(15);
    await expect(repo.getProviderApiKey(user.id, 'gemini')).resolves.toBe(
      'AIza-tal-gemini',
    );
    await expect(repo.getProviderApiKey(user.id, 'anthropic')).resolves.toBe(
      'sk-ant-user',
    );
  });
});
