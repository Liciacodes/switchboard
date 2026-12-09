# Switchboard

One OpenAI-compatible API in front of Groq, Gemini and OpenRouter, with API keys, rate limits, caching, automatic fallback and usage logging.

```mermaid
flowchart LR
    App[Your app] -->|POST /v1/chat/completions<br/>Bearer sb_...| SB[Switchboard]
    SB -->|key check + usage log| PG[(Postgres)]
    SB -->|rate limits + cache| R[(Redis)]
    SB -->|1st| Groq
    SB -.->|on timeout, 429, 5xx,<br/>401, 403, 404| Gemini
    SB -.->|same| OpenRouter
```

## Run it with Docker

```sh
cp .env.example .env
```

Edit `.env`: set `POSTGRES_PASSWORD` and paste in your provider keys (any provider left empty is skipped). On Windows, if Postgres fails to start on port 5432, set `POSTGRES_HOST_PORT=15432`.

```sh
docker compose up -d --build     # postgres, redis, migrations, then the API
docker compose ps -a             # api should be "healthy"; migrate "exited (0)"
curl http://localhost:3000/health
```

Stop it with `docker compose down` (add `-v` to also delete the database).

Running outside Docker (`npm run dev`, tests): after `npm install`, run `npm run prisma:generate` once, and keep `DATABASE_URL`'s port and password in step with `POSTGRES_HOST_PORT` and `POSTGRES_PASSWORD`.

## Create a key

```sh
docker compose exec api node dist/scripts/keys.js create --name my-app
docker compose exec api node dist/scripts/keys.js create --name batch-job --rpm 10 --rpd 1000
docker compose exec api node dist/scripts/keys.js list
docker compose exec api node dist/scripts/keys.js revoke sb_AbC123xYz   # prefix or id
```

The full key is printed once and never stored; only its hash is kept.

## Call it

```sh
curl http://localhost:3000/v1/chat/completions \
  -H "Authorization: Bearer sb_your_key_here" \
  -H "Content-Type: application/json" \
  -d '{"model": "default", "messages": [{"role": "user", "content": "Hello"}]}'
```

- `model` is an alias from [src/config/models.ts](src/config/models.ts) (`default`, `fast`), tried across providers in `PROVIDER_ORDER`, or a pinned `provider/model` such as `groq/openai/gpt-oss-120b` (no fallback).
- Response headers: `X-Cache` (`HIT`/`MISS`), `X-Switchboard-Provider`, `X-Request-Id`, `X-RateLimit-*`. Send `Cache-Control: no-cache` to skip the cache.

## Add a provider

Any provider with an OpenAI-compatible API (Mistral here) needs one new file:

```ts
// src/providers/mistral.ts
import { createOpenAICompatibleProvider } from "./openaiCompatible.js";
import type { ProviderFactory } from "./types.js";

export const createMistral: ProviderFactory = ({ apiKey, fetch }) =>
  createOpenAICompatibleProvider({ name: "mistral", baseUrl: "https://api.mistral.ai/v1", apiKey, fetch });
```

And one line in [src/providers/registry.ts](src/providers/registry.ts): `mistral: createMistral,`. Then set `MISTRAL_API_KEY`, add `mistral` to `PROVIDER_ORDER`, and give it a model under each alias in `models.ts`.

## Dashboard

A small admin dashboard in [dashboard/](dashboard/) (Next.js): an overview of traffic, key management, and recent requests. It talks to Switchboard's `/admin` endpoints from its server only, so the admin token never reaches the browser.

1. Set `ADMIN_TOKEN` in `.env` (32+ characters; `.env.example` shows how to generate one) and restart: `docker compose up -d --build`.
2. Copy `dashboard/.env.example` to `dashboard/.env.local` and put the same token in it.
3. Run it:

```sh
cd dashboard
npm install
npm run dev        # http://localhost:3001
```

**The dashboard has no login.** Anyone who can open it can create and revoke keys, so run it only on your own machine. Add a login before deploying it anywhere.

## Known limitations

- **A 400 or 422 from a provider stops the request, with no fallback.** These usually mean the request itself is wrong. But if only one provider rejects a parameter that the others accept, the caller gets that error instead of trying the next provider.
- **No streaming.** `stream: true` is rejected with a 400.
- **If Redis is down, Switchboard keeps serving with no rate limits or cache.** It logs an error each time.
- **Usage rows for cache hits have no token counts.**
- **Rate limits use fixed one-minute and one-day windows,** so a key can send up to twice its limit across a window boundary.
