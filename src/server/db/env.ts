import { z } from 'zod';

// Shared by server-only app modules and local CLI scripts; browser code must not import this file directly.
const envSchema = z.object({
  AUTH_SESSION_SECRET: z.string().min(32),
});

export function getEnv() {
  return envSchema.parse({
    AUTH_SESSION_SECRET: process.env.AUTH_SESSION_SECRET,
  });
}
