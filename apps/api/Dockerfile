# syntax=docker/dockerfile:1

FROM node:22-alpine AS base
ENV PNPM_HOME="/pnpm"
ENV PATH="$PNPM_HOME:$PATH"
ENV CI=true
RUN apk add --no-cache openssl \
  && corepack enable \
  && corepack prepare pnpm@10.29.1 --activate

FROM base AS builder
WORKDIR /app

COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY packages/tsconfig/package.json packages/tsconfig/package.json
COPY packages/shared/package.json packages/shared/package.json
COPY apps/api/package.json apps/api/package.json

RUN pnpm install --frozen-lockfile --filter @tracepulse/api...

COPY packages/tsconfig packages/tsconfig
COPY packages/shared packages/shared
COPY apps/api apps/api

RUN pnpm --filter @tracepulse/shared build \
  && pnpm --filter @tracepulse/api prisma:generate \
  && pnpm --filter @tracepulse/api build \
  && mkdir -p /app/prisma-generated \
  && cp -R /app/node_modules/.pnpm/@prisma+client*/node_modules/.prisma /app/prisma-generated/.prisma

FROM base AS prod-deps
WORKDIR /app

COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY packages/tsconfig/package.json packages/tsconfig/package.json
COPY packages/shared/package.json packages/shared/package.json
COPY apps/api/package.json apps/api/package.json

RUN pnpm install --frozen-lockfile --prod --filter @tracepulse/api...

FROM node:22-alpine AS runner
WORKDIR /app
RUN apk add --no-cache openssl wget \
  && addgroup -g 1001 -S tracepulse \
  && adduser -S tracepulse -u 1001

ENV NODE_ENV=production
ENV PORT=4000

COPY --from=builder --chown=tracepulse:tracepulse /app/package.json ./package.json
COPY --from=builder --chown=tracepulse:tracepulse /app/pnpm-workspace.yaml ./pnpm-workspace.yaml
COPY --from=prod-deps --chown=tracepulse:tracepulse /app/node_modules ./node_modules
COPY --from=builder --chown=tracepulse:tracepulse /app/prisma-generated/.prisma /tmp/.prisma
RUN set -e; \
  for dir in /app/node_modules/.pnpm/@prisma+client*/node_modules; do \
    cp -R /tmp/.prisma "$dir/.prisma"; \
  done; \
  chown -R tracepulse:tracepulse /app/node_modules/.pnpm/@prisma+client*/node_modules/.prisma; \
  rm -rf /tmp/.prisma
COPY --from=builder --chown=tracepulse:tracepulse /app/packages/shared/package.json ./packages/shared/package.json
COPY --from=builder --chown=tracepulse:tracepulse /app/packages/shared/dist ./packages/shared/dist
COPY --from=builder --chown=tracepulse:tracepulse /app/apps/api/package.json ./apps/api/package.json
COPY --from=prod-deps --chown=tracepulse:tracepulse /app/apps/api/node_modules ./apps/api/node_modules
COPY --from=builder --chown=tracepulse:tracepulse /app/apps/api/dist ./apps/api/dist
COPY --from=builder --chown=tracepulse:tracepulse /app/apps/api/prisma ./apps/api/prisma

USER tracepulse
WORKDIR /app/apps/api

EXPOSE 4000

HEALTHCHECK --interval=15s --timeout=5s --start-period=15s --retries=3 \
  CMD wget --spider -q http://127.0.0.1:4000/health || exit 1

CMD ["node", "dist/main.js"]
