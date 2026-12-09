# Kinship

A quiet, anonymous-first connection network where profiles stay hidden until both people mutually choose to reveal their identities.

## Requirements

- **Node.js 24+** (`node:sqlite` + native TypeScript stripping)

## Local Development

```bash
npm install
npm run dev
```

- Frontend (Vite HMR): `http://localhost:5173`
- Backend API: `http://localhost:3001`

## Production Build & Run

```bash
npm run build
NODE_ENV=production SEED_DEMO=false COOKIE_SECURE=true TRUST_PROXY=true npm start
```

## Free Hosting on Vercel Hobby + Turso ($0/month)

1. Push this repo to GitHub.
2. Create a free [Turso](https://turso.tech) database (or install Turso from the Vercel Marketplace: `vercel integration add tursocloud`) to get `TURSO_DATABASE_URL` and `TURSO_AUTH_TOKEN`.
3. Import the GitHub repo in [Vercel](https://vercel.com/new) (Hobby plan, free):
   - Framework Preset: **Vite** (configured automatically via [`vercel.json`](./vercel.json))
   - Add Environment Variables:
     - `TURSO_DATABASE_URL`
     - `TURSO_AUTH_TOKEN`
     - `SEED_DEMO` (`false` for real users, or `true` if you want demo accounts `@ava`/`@leo`/`@mia`/`@raj`)
4. Deploy — Vercel builds `dist/` to the global CDN and serves `/api/*` via [`api/index.ts`](./api/index.ts) backed by Turso.

## Docker Deployment

Mount a persistent volume at `/data` so the SQLite database survives container restarts:

```bash
docker build -t kinship .
docker run -d -p 3001:3001 -v kinship_data:/data -e COOKIE_SECURE=false kinship
```

Set `COOKIE_SECURE=true` (the default for HTTPS deployments) when terminating TLS at a reverse proxy or load balancer.

## Environment Variables

See [`.env.example`](./.env.example):

- `PORT` (default `3001`)
- `HOST` (default `0.0.0.0`)
- `DB_PATH` (default `./data/kinship.db`; `/data/kinship.db` in Docker)
- `SEED_DEMO` (defaults to `true` outside production, `false` when `NODE_ENV=production`)
- `ADMIN_EMAIL` (email address automatically granted access to `/admin`)
- `TRUST_PROXY` (`true` behind reverse proxies so rate limiting uses `X-Forwarded-For`)
- `COOKIE_SECURE` (`true` to always set `Secure` on session cookies)

## Checks

```bash
npm run typecheck
npm test
npm run build
```

## Private Admin Setup

To create your own admin account without exposing your email or password in code or demo data:

```bash
npm run create-admin
```

This prompts privately in your terminal (password input masked), creates or promotes your admin account, hides it from **Find people**, and revokes admin access from the demo `@ava` account. You can also set `ADMIN_EMAIL` in `.env` (gitignored) or your hosting environment variables.

## GitHub Automation (Security Patching & AI Bug Fixing)

- **Dependabot** (`.github/dependabot.yml`): Opens weekly grouped PRs for `npm`, `docker`, and `github-actions`, plus automatic security update PRs.
- **CI & Audit** (`.github/workflows/ci.yml`): Runs `typecheck`, `npm test`, `npm run build`, and `npm audit --audit-level=high` on every push and PR.
- **CodeQL** (`.github/workflows/codeql.yml`): Weekly and PR static security analysis (`javascript-typescript`), compatible with GitHub Copilot Autofix.
- **OpenHands AI Issue Resolver** (`.github/workflows/openhands-resolver.yml`): Opt-in autonomous bug-fixing agent triggered when a repository maintainer labels an issue `fix-me` or comments `@openhands-agent`.
  - To enable: set Repository Variable `ENABLE_OPENHANDS=true`, set Secrets `PAT_TOKEN`, `PAT_USERNAME`, and `LLM_API_KEY` (plus optional `LLM_BASE_URL` / variable `LLM_MODEL`), and allow GitHub Actions to create PRs under **Settings → Actions → General**.

