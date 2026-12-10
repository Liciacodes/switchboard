# Images from one file:
#   build    -> compiles the app (used by the others, never run itself)
#   migrate  -> runs `prisma migrate deploy` once, then exits
#   runtime  -> the API server: compiled code + production packages only
#   render   -> migrations, then the API, in one container (the default target)
#
# Keeping migrations in their own image keeps the Prisma command-line tool
# (about 250 MB with its extras) out of the API image. docker compose uses
# migrate + runtime. Hosts with no separate release step, like Render's free
# plan, build the last stage: render.

# ---------- build ----------
FROM node:22-slim AS build
# Prisma's migration engine needs OpenSSL, which the slim image leaves out.
# Installed before `npm ci` so Prisma downloads the engine that matches it.
RUN apt-get update \
  && apt-get install -y --no-install-recommends openssl \
  && rm -rf /var/lib/apt/lists/*
WORKDIR /app

# Copy the package files first: Docker caches this layer, so `npm ci` only
# re-runs when dependencies change, not on every code edit.
COPY package.json package-lock.json ./
RUN npm ci --no-fund --no-audit

COPY tsconfig.json tsconfig.build.json prisma.config.ts ./
COPY prisma ./prisma
COPY src ./src
COPY scripts ./scripts

RUN npx prisma generate && npm run build

# ---------- migrate ----------
# Has the full toolchain, including the Prisma CLI. Needs DATABASE_URL.
FROM build AS migrate
USER node
CMD ["./node_modules/.bin/prisma", "migrate", "deploy"]

# ---------- production packages ----------
FROM build AS prod-deps
# --omit=optional too: npm marks the Prisma CLI "devOptional" (it is an optional
# peer of @prisma/client), so --omit=dev alone would keep it. The only truly
# optional production package is pg-cloudflare, which is unused on Node.
RUN npm prune --omit=dev --omit=optional

# ---------- runtime ----------
FROM node:22-slim AS runtime
ENV NODE_ENV=production
WORKDIR /app

COPY --from=prod-deps --chown=node:node /app/package.json ./
COPY --from=prod-deps --chown=node:node /app/node_modules ./node_modules
COPY --from=build --chown=node:node /app/dist ./dist

# Run as the unprivileged "node" user, not root.
USER node
EXPOSE 3000

# Node is the main process, so it receives SIGTERM and shuts down cleanly.
CMD ["node", "dist/src/server.js"]

# ---------- render ----------
# Keeps the full toolchain (it needs the Prisma CLI). On every start it applies
# any new migrations, then starts the API in the same Node process, so SIGTERM
# still reaches the server. If migrations fail, the API doesn't start.
FROM build AS render
ENV NODE_ENV=production
USER node
EXPOSE 3000
CMD ["node", "dist/scripts/deploy-start.js"]
