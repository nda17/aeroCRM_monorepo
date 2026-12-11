# syntax=docker/dockerfile:1

FROM node:24.21.0-alpine3.23@sha256:9ec4a2e289874ed0d722e1772ec2de45d2801541db8612f3638b26f128c69ac2 AS base

WORKDIR /app

ENV HUSKY=0
ENV PNPM_VERSION=9.15.9

RUN apk add --no-cache openssl \
	&& corepack enable \
	&& NODE_OPTIONS=--dns-result-order=ipv4first corepack prepare pnpm@${PNPM_VERSION} --activate

FROM base AS deps

COPY package.json pnpm-lock.yaml ./
RUN pnpm install --frozen-lockfile

FROM base AS builder

ENV CHECKPOINT_DISABLE=1

COPY --from=deps /app/node_modules ./node_modules
COPY package.json pnpm-lock.yaml tsconfig.json tsconfig.build.json ./
COPY prisma ./prisma
COPY src ./src

RUN DEBUG=prisma:cli:bin,prisma:cli:checkpoint timeout -k 10 120 node node_modules/prisma/build/index.js generate --schema prisma/schema.prisma \
	&& pnpm run build \
	&& pnpm prune --prod --ignore-scripts \
	&& DEBUG=prisma:cli:bin,prisma:cli:checkpoint timeout -k 10 120 node node_modules/prisma/build/index.js generate --schema prisma/schema.prisma || exit $?

FROM base AS runtime

RUN addgroup -S -g 1001 aerocrm \
	&& adduser -S -D -H -u 1001 -G aerocrm aerocrm

ARG APP_REVISION=unknown

ENV NODE_ENV=production
ENV MODE=production
ENV APP_REVISION=${APP_REVISION}

LABEL org.opencontainers.image.title="aerocrm-crm-customers" \
	org.opencontainers.image.revision=${APP_REVISION}

COPY --from=builder --chown=aerocrm:aerocrm /app/node_modules ./node_modules
COPY --from=builder --chown=aerocrm:aerocrm /app/dist ./dist
COPY --from=builder --chown=aerocrm:aerocrm /app/prisma ./prisma
COPY --from=builder --chown=aerocrm:aerocrm /app/package.json ./package.json

# Public migration code must also be readable by the capability-free verifier.
RUN chmod -R a+rX /app/prisma

USER aerocrm

EXPOSE 5320

CMD ["node", "dist/src/main.js"]
