# Legz & Co — staging/production image. Build-time VITE_* vars must be passed
# as build args (they are baked into the client bundle); server secrets are
# runtime env only, never build args. On Railway, service variables whose
# names match the ARG declarations below are passed as build args
# automatically — set VITE_APP_ID / VITE_OAUTH_PORTAL_URL / VITE_FRONTEND_URL
# (and REQUIRE_VITE_ENV=1) as service variables BEFORE the first build, and
# rebuild (not just restart) after changing them.
FROM node:26-alpine AS build
RUN corepack enable
WORKDIR /app
# patches/ must be present before install: package.json declares
# pnpm.patchedDependencies (wouter), and pnpm fails the install
# when the patch file is missing.
COPY package.json pnpm-lock.yaml ./
COPY patches ./patches
RUN pnpm install --frozen-lockfile
COPY . .
ARG VITE_APP_ID=""
ARG VITE_OAUTH_PORTAL_URL=""
ARG VITE_FRONTEND_URL=""
# Fail the build when VITE_APP_ID / VITE_OAUTH_PORTAL_URL are missing or
# malformed instead of shipping a bundle with dead sign-in. Pass
# --build-arg REQUIRE_VITE_ENV=0 only for a throwaway demo image.
ARG REQUIRE_VITE_ENV="1"
ARG VITE_ANALYTICS_ENDPOINT=""
ARG VITE_ANALYTICS_WEBSITE_ID=""
ENV VITE_APP_ID=$VITE_APP_ID VITE_OAUTH_PORTAL_URL=$VITE_OAUTH_PORTAL_URL \
    VITE_FRONTEND_URL=$VITE_FRONTEND_URL REQUIRE_VITE_ENV=$REQUIRE_VITE_ENV \
    VITE_ANALYTICS_ENDPOINT=$VITE_ANALYTICS_ENDPOINT \
    VITE_ANALYTICS_WEBSITE_ID=$VITE_ANALYTICS_WEBSITE_ID
RUN pnpm build && pnpm prune --prod

FROM node:26-alpine
WORKDIR /app
ENV NODE_ENV=production
COPY --from=build /app/dist ./dist
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/package.json ./package.json
COPY drizzle ./drizzle
COPY scripts ./scripts
# Runtime needs no write access to /app (uploads go to the storage
# proxy); run unprivileged. The entrypoint applies journaled migrations
# from ./drizzle via drizzle-orm's migrator (a runtime dependency) before
# starting the server — no drizzle-kit, no repo checkout. The demo seed
# still runs from a checkout only (it refuses NODE_ENV=production).
RUN chmod +x scripts/docker-entrypoint.sh
USER node
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --retries=3 \
  CMD wget -qO- http://127.0.0.1:${PORT:-3000}/healthz || exit 1
ENTRYPOINT ["scripts/docker-entrypoint.sh"]
CMD ["node", "dist/index.js"]
