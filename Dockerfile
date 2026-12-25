# Legz & Co — staging/production image. Build-time VITE_* vars must be passed
# as build args (they are baked into the client bundle); server secrets are
# runtime env only, never build args.
FROM node:22-alpine AS build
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
ARG REQUIRE_VITE_ENV=""
ARG VITE_ANALYTICS_ENDPOINT=""
ARG VITE_ANALYTICS_WEBSITE_ID=""
ENV VITE_APP_ID=$VITE_APP_ID VITE_OAUTH_PORTAL_URL=$VITE_OAUTH_PORTAL_URL \
    VITE_FRONTEND_URL=$VITE_FRONTEND_URL REQUIRE_VITE_ENV=$REQUIRE_VITE_ENV \
    VITE_ANALYTICS_ENDPOINT=$VITE_ANALYTICS_ENDPOINT \
    VITE_ANALYTICS_WEBSITE_ID=$VITE_ANALYTICS_WEBSITE_ID
RUN pnpm build && pnpm prune --prod

FROM node:22-alpine
WORKDIR /app
ENV NODE_ENV=production
COPY --from=build /app/dist ./dist
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/package.json ./package.json
COPY drizzle ./drizzle
COPY scripts ./scripts
# Runtime needs no write access to /app (uploads go to the storage
# proxy); run unprivileged. Migrations/seed run from a repo checkout,
# not this image (drizzle-kit is a devDependency, pruned above, and
# the demo seed refuses NODE_ENV=production by design).
USER node
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --retries=3 \
  CMD wget -qO- http://127.0.0.1:${PORT:-3000}/healthz || exit 1
CMD ["node", "dist/index.js"]
