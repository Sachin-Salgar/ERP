# syntax=docker/dockerfile:1.7

FROM node:26.14.0-alpine3.24@sha256:0b8e30cad39525bc7475b098af04fae90f37a981945a51bc129288087ec9129f AS builder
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

FROM alpine:3.24@sha256:f59abe656b692d901e184be3445e084786602108599d2a51d229c0f5a48c71bf AS runtime
WORKDIR /app

ENV NODE_ENV=production

RUN apk add --no-cache --upgrade \
    busybox=1.37.0-r32 \
    busybox-binsh=1.37.0-r32 \
    ssl_client=1.37.0-r32 \
    libcrypto3=3.5.10-r0 \
    libssl3=3.5.10-r0 \
    libgcc=15.2.0-r5 \
    libstdc++=15.2.0-r5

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
