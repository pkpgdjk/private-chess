import { beforeEach, describe, expect, it, vi } from 'vitest';

const getCloudflareContextMock = vi.hoisted(() => vi.fn());

vi.mock('@opennextjs/cloudflare', () => ({
  getCloudflareContext: getCloudflareContextMock,
}));

describe('D1 client', () => {
  beforeEach(() => {
    vi.resetModules();
    vi.clearAllMocks();
  });

  it('returns env.DB from getCloudflareContext', async () => {
    const fakeDb = { prepare: vi.fn(), batch: vi.fn() };
    getCloudflareContextMock.mockResolvedValue({ env: { DB: fakeDb } });

    const { getDb, withDb } = await import('@/server/db/client');

    await expect(getDb()).resolves.toBe(fakeDb);
    await expect(withDb(async (db) => db)).resolves.toBe(fakeDb);
    expect(getCloudflareContextMock).toHaveBeenCalledWith({ async: true });
  });

  it('throws when the D1 binding is missing', async () => {
    getCloudflareContextMock.mockResolvedValue({ env: {} });

    const { getDb } = await import('@/server/db/client');

    await expect(getDb()).rejects.toThrow(
      'Cloudflare D1 binding "DB" is not configured',
    );
  });
});
