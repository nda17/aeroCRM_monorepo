FROM node:24.21.0-bookworm-slim@sha256:d6aa754f16b3197301076f047b5def2f02ea1dbbc2ca920407d46d7ec7f87b20 AS base

RUN apt-get update \
	&& apt-get install --yes --no-install-recommends ca-certificates openssl \
	&& rm -rf /var/lib/apt/lists/*

FROM base AS build

ENV CHECKPOINT_DISABLE=1

ENV PNPM_HOME=/pnpm
ENV PATH=$PNPM_HOME:$PATH
ARG PNPM_VERSION=9.15.9
RUN corepack enable \
	&& for attempt in 1 2 3; do \
		if NODE_OPTIONS=--dns-result-order=ipv4first corepack prepare pnpm@${PNPM_VERSION} --activate; then break; fi; \
		if [ "$attempt" = 3 ]; then exit 1; fi; \
		sleep "$attempt"; \
	done
WORKDIR /app

COPY package.json pnpm-lock.yaml ./
RUN pnpm install --frozen-lockfile

COPY . .
RUN DEBUG=prisma:cli:bin,prisma:cli:checkpoint timeout -k 10 120 node node_modules/prisma/build/index.js generate --schema prisma/schema.prisma \
	&& pnpm build \
	&& pnpm prune --prod

FROM base AS runtime

ARG APP_REVISION=unknown
ENV APP_REVISION=${APP_REVISION}
LABEL org.opencontainers.image.title="aerocrm-billing" \
	org.opencontainers.image.revision="$APP_REVISION"

ENV NODE_ENV=production
WORKDIR /app
RUN groupadd --system --gid 1001 billing \
	&& useradd --system --uid 1001 --gid billing --home-dir /app billing

COPY --from=build --chown=billing:billing /app/dist ./dist
COPY --from=build --chown=billing:billing /app/node_modules ./node_modules
COPY --from=build --chown=billing:billing /app/package.json ./package.json
COPY --from=build --chown=billing:billing /app/prisma ./prisma

USER billing
EXPOSE 4800 4801 4802 4803
CMD ["node", "dist/src/main.js"]
