# syntax=docker/dockerfile:1.7

FROM node:26.13.1-alpine3.24 AS builder
WORKDIR /app

COPY package.json package-lock.json ./
RUN npm ci

COPY tsconfig.json tsconfig.build.json ./
COPY src ./src
RUN npm run build
# TypeScript does not copy SQL migration assets into dist. The runtime migration
# runner resolves these files relative to dist/infrastructure/database/.
RUN cp -R src/infrastructure/database/migrations dist/infrastructure/database/
RUN npm prune --omit=dev

FROM alpine:3.24 AS runtime
WORKDIR /app

ENV NODE_ENV=production

# Keep these packages on the latest patched versions in the Alpine 3.24
# repository. Exact revision pins become unavailable as Alpine publishes
# security updates, making otherwise valid image builds fail.
RUN apk add --no-cache \
    libcrypto3 \
    libssl3 \
    libstdc++

COPY --from=builder /usr/local/bin/node /usr/local/bin/node
COPY --from=builder /app/node_modules ./node_modules
COPY --from=builder /app/package.json ./package.json
COPY --from=builder /app/dist ./dist
COPY scripts/platform-security.sql ./scripts/platform-security.sql

USER 1000
EXPOSE 3000

HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD node -e "const port=process.env.PORT||'3000';const prefix=process.env.API_PREFIX||'/api/v1';fetch('http://127.0.0.1:'+port+prefix+'/health/ready').then(r=>{if(!r.ok)process.exit(1)}).catch(()=>process.exit(1))"

CMD ["node", "dist/main.js"]
