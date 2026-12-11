FROM oven/bun:1.3.14 AS base

WORKDIR /app
COPY package.json bun.lock ./
RUN bun install --frozen-lockfile

FROM base AS build
COPY prisma ./prisma
COPY prisma.config.ts tsconfig.json ./
COPY src ./src
RUN DATABASE_URL=postgresql://build:build@localhost:5432/build bunx prisma generate
RUN bun run build

# One-shot migration/seed image, built in CI rather than on the hosting VM.
FROM build AS maintenance
ENV NODE_ENV=production
USER bun
CMD ["bun", "dist/scripts/prepare.js"]

FROM oven/bun:1.3.14 AS runtime
WORKDIR /app
ENV NODE_ENV=production

COPY package.json bun.lock ./
RUN bun install --production --frozen-lockfile
COPY --from=build /app/dist ./dist
COPY --from=build /app/node_modules/.prisma ./node_modules/.prisma

USER bun
EXPOSE 3000
CMD ["bun", "dist/server.js"]
