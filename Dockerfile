# LodgeWare container image (multi-stage, non-root, /data volume).
# Build locally:  docker build -t lodgeware:local .
# Do not push this image to a public registry from the production host.
# syntax=docker/dockerfile:1

FROM node:20-bookworm-slim AS deps
WORKDIR /src/apps/web
COPY apps/web/package.json apps/web/package-lock.json ./
COPY apps/web/prisma ./prisma
RUN npm ci

FROM node:20-bookworm-slim AS build
WORKDIR /src
COPY --from=deps /src/apps/web/node_modules ./apps/web/node_modules
COPY apps/web ./apps/web
COPY tenants ./tenants
WORKDIR /src/apps/web
ENV NEXT_TELEMETRY_DISABLED=1
ENV NODE_ENV=production
# Build-time placeholders only. The running container uses /data and runtime env.
# Public pages that read tenant data are force-dynamic and are not baked to a lodge.
ENV TENANT_SLUG=example
ENV LODGEWARE_ROOT=/src
ENV NEXTAUTH_URL=http://localhost:3000
ENV SITE_URL=http://localhost:3000
# Fonts are bundled under apps/web/src/fonts (no Google Fonts download at build time).
RUN npm run build && test -f .next/BUILD_ID
# Prisma's engine detector on bookworm-slim can pick OpenSSL 1.1; generate the 3.0 engine explicitly.
ENV PRISMA_CLI_BINARY_TARGETS=debian-openssl-3.0.x
RUN npx prisma generate

FROM node:20-bookworm-slim AS runner
RUN apt-get update \
  && apt-get install -y --no-install-recommends openssl ca-certificates wget python3 gosu \
  && rm -rf /var/lib/apt/lists/* \
  && groupadd --gid 1001 lodgeware \
  && useradd --uid 1001 --gid lodgeware --home-dir /data --shell /usr/sbin/nologin lodgeware \
  && mkdir -p /data /opt/lodgeware/apps/web \
  && chown lodgeware:lodgeware /data

WORKDIR /opt/lodgeware
COPY --from=build --chown=lodgeware:lodgeware /src/tenants ./tenants
COPY --from=build --chown=lodgeware:lodgeware /src/apps/web/package.json ./apps/web/package.json
COPY --from=build --chown=lodgeware:lodgeware /src/apps/web/package-lock.json ./apps/web/package-lock.json
COPY --from=build --chown=lodgeware:lodgeware /src/apps/web/next.config.ts ./apps/web/next.config.ts
COPY --from=build --chown=lodgeware:lodgeware /src/apps/web/tsconfig.json ./apps/web/tsconfig.json
COPY --from=build --chown=lodgeware:lodgeware /src/apps/web/public ./apps/web/public
COPY --from=build --chown=lodgeware:lodgeware /src/apps/web/prisma ./apps/web/prisma
COPY --from=build --chown=lodgeware:lodgeware /src/apps/web/scripts ./apps/web/scripts
COPY --from=build --chown=lodgeware:lodgeware /src/apps/web/src ./apps/web/src
COPY --from=build --chown=lodgeware:lodgeware /src/apps/web/.next ./apps/web/.next
COPY --from=build --chown=lodgeware:lodgeware /src/apps/web/node_modules ./apps/web/node_modules
COPY --chown=lodgeware:lodgeware deploy/docker/entrypoint.sh /opt/lodgeware/entrypoint.sh
COPY --chown=lodgeware:lodgeware deploy/docker/setup-wizard.py /opt/lodgeware/setup-wizard.py
RUN chmod 0755 /opt/lodgeware/entrypoint.sh /opt/lodgeware/setup-wizard.py

ENV NODE_ENV=production
ENV NEXT_TELEMETRY_DISABLED=1
ENV PORT=3000
ENV PRISMA_CLI_BINARY_TARGETS=debian-openssl-3.0.x
ENV HOST=0.0.0.0
ENV LODGEWARE_ROOT=/opt/lodgeware
ENV LODGEWARE_DATA=/data
ENV TENANT_FILE=/data/tenant.json
ENV DATABASE_URL=file:/data/dev.db
ENV UPLOAD_DIR=/data/uploads
ENV HOME=/data

EXPOSE 3000
VOLUME ["/data"]

HEALTHCHECK --interval=30s --timeout=5s --start-period=45s --retries=3 \
  CMD wget -qO- http://127.0.0.1:3000/ >/dev/null || exit 1

ENTRYPOINT ["/opt/lodgeware/entrypoint.sh"]
