# syntax=docker/dockerfile:1

FROM node:22-alpine AS base
ENV PNPM_HOME="/pnpm"
ENV PATH="$PNPM_HOME:$PATH"
ENV CI=true
RUN corepack enable && corepack prepare pnpm@10.29.1 --activate

FROM base AS builder
WORKDIR /app

ARG NEXT_PUBLIC_API_URL=http://localhost:4000
ENV NEXT_PUBLIC_API_URL=$NEXT_PUBLIC_API_URL
ENV NEXT_TELEMETRY_DISABLED=1

COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY packages/tsconfig/package.json packages/tsconfig/package.json
COPY packages/shared/package.json packages/shared/package.json
COPY apps/web/package.json apps/web/package.json

RUN pnpm install --frozen-lockfile --filter @tracepulse/web...

COPY packages/tsconfig packages/tsconfig
COPY packages/shared packages/shared
COPY apps/web apps/web

RUN pnpm --filter @tracepulse/shared build \
  && pnpm --filter @tracepulse/web build

FROM node:22-alpine AS runner
WORKDIR /app
RUN apk add --no-cache wget \
  && addgroup -g 1001 -S tracepulse \
  && adduser -S tracepulse -u 1001

ENV NODE_ENV=production
ENV PORT=3000
ENV HOSTNAME="0.0.0.0"
ENV NEXT_TELEMETRY_DISABLED=1

COPY --from=builder --chown=tracepulse:tracepulse /app/apps/web/.next/standalone ./
COPY --from=builder --chown=tracepulse:tracepulse /app/apps/web/.next/static ./apps/web/.next/static

USER tracepulse

EXPOSE 3000

HEALTHCHECK --interval=15s --timeout=5s --start-period=15s --retries=3 \
  CMD wget --spider -q http://127.0.0.1:3000/login || exit 1

CMD ["node", "apps/web/server.js"]
