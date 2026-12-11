# Private Chess

Private Chess is a Next.js chess trainer with a custom username/password login, Cloudflare D1 persistence, a mobile-first web board, browser Stockfish, and server-side AI coach routes for Google Gemini, Anthropic, or OpenAI.

It is installable as a PWA. The PWA is online-only: it registers a service worker for installability but does not cache pages or provide offline gameplay.

## Stack

- Next.js App Router
- Cloudflare Workers via OpenNext
- Cloudflare D1 (SQLite)
- Custom session auth
- `chess.js`, Zustand, Vitest
- Google Gemini API (`generateContent` with Thinking & Structured Outputs), Anthropic Messages API, and OpenAI Responses API from server routes only

## Local Development

1. Install dependencies:

```bash
node --version
npm install
```

Use Node 22 or newer.

2. Create `.env.local` from `.env.example`:

```bash
cp .env.example .env.local
```

Set:

```text
AUTH_SESSION_SECRET=replace-with-at-least-32-characters
```

3. Apply local D1 migrations:

```bash
npm run db:migrate:local
```

4. Create a local user:

```bash
npm run user:create -- tokyo
```

The password prompt requires at least 8 characters.

5. Start the website:

```bash
npm run dev
```

Open http://localhost:3000 and log in with the created username.

## Useful Commands

```bash
npm run dev
npm run build
npm run typecheck
npm run lint
npm run test
```

User management (defaults to local D1; pass `--remote` to target the Cloudflare D1 database):

```bash
npm run user:create -- <username> [--remote]
npm run user:reset-password -- <username> [--remote]
npm run user:disable -- <username> [--remote]
```

Database setup and types:

```bash
npm run db:migrate:local
npm run db:migrate:remote
npm run cf-typegen
```

## Deploy To Cloudflare Workers

This project is configured for Cloudflare Workers through OpenNext, not Cloudflare Pages.

### One-time Cloudflare setup

1. Log in locally:

```bash
npx wrangler login
```

2. Create a Cloudflare D1 database:

```bash
npx wrangler d1 create private-chess
```

Copy the returned `database_id` into `wrangler.jsonc` under `d1_databases[0].database_id`.

3. Apply D1 migrations remotely and create your user:

```bash
npm run db:migrate:remote
npm run user:create -- <username> --remote
```

4. Create a production secrets file. This file is ignored by git:

```bash
cat > .env.production <<'EOF'
AUTH_SESSION_SECRET=replace-with-at-least-32-characters
EOF
```

5. Deploy once with the secrets file:

```bash
./node_modules/.bin/opennextjs-cloudflare build
./node_modules/.bin/wrangler deploy --secrets-file .env.production
```

After the Worker has secrets, normal deploys preserve them:

```bash
npm run deploy
```

Build and preview the Worker locally:

```bash
npm run preview
```

Deploy:

```bash
npm run deploy
```

The Worker declares these required Cloudflare secrets in `wrangler.jsonc`:

```text
AUTH_SESSION_SECRET
```

Each user saves their own Gemini, Anthropic, or OpenAI key in Settings. Keys are encrypted with `AUTH_SESSION_SECRET` before they are stored in D1, and API responses only return saved-key status.

### GitHub Actions deploy

The deploy workflow lives at `.github/workflows/deploy-cloudflare.yml`. It runs on pushes to `main` and can also be started manually from GitHub Actions.

Add these GitHub secrets under repository secrets or the `production` environment:

```text
CLOUDFLARE_ACCOUNT_ID
CLOUDFLARE_API_TOKEN
AUTH_SESSION_SECRET
```

Make sure `wrangler.jsonc` already has the real `database_id` (not the `00000000-0000-0000-0000-000000000000` local placeholder). The workflow installs dependencies, runs server-side checks, builds the OpenNext Worker, applies remote D1 migrations, writes a temporary `.wrangler-secrets.env` file from GitHub secrets, and deploys with:

```bash
wrangler deploy --secrets-file .wrangler-secrets.env
```

Do not commit `.env.production`, `.env.local`, or `.wrangler-secrets.env`.

## Project Structure

```text
app/
  (app)/              Protected app pages
  (public)/login      Login flow
  api/                Auth, settings, game, coach routes
migrations/           Cloudflare D1 SQL migrations
scripts/              User management and D1 CLI helpers
src/
  client/             Browser API helpers and Zustand stores
  components/web/     Web UI, board, cards, settings
  engine/             chess.js helpers and Stockfish worker client
  server/             Auth, D1, repositories, AI providers
  types/              Shared chess and settings types
tests/
  server/             Vitest server tests
```

## Notes

- There is no public registration. Use the local user CLI to add accounts.
- The app is mobile-first but also supports desktop.
- The browser Stockfish worker uses cross-origin isolation headers configured in `next.config.ts`.
