# ---- build ----
FROM oven/bun:1 AS build
WORKDIR /app
COPY package.json bun.lock bunfig.toml ./
RUN bun install --frozen-lockfile
COPY . .
RUN bun run build

# ---- runtime ----
FROM node:22-slim
WORKDIR /app
ENV NODE_ENV=production PORT=3000
# servidor já empacotado + o necessário para migrar e criar usuário
COPY --from=build /app/.output ./.output
COPY --from=build /app/db ./db
COPY --from=build /app/scripts ./scripts
COPY --from=build /app/node_modules/postgres ./node_modules/postgres
COPY package.json ./
USER node
EXPOSE 3000
# Aplica migrações pendentes e sobe o servidor.
CMD ["sh", "-c", "node scripts/migrate.mjs && node .output/server/index.mjs"]
