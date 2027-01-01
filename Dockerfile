# A compilação acontece só aqui, na criação da imagem. O contêiner em produção nunca compila.
# ---- build ----
FROM node:22 AS build
WORKDIR /app
RUN npm i -g bun@1
COPY package.json bun.lock bunfig.toml ./
RUN bun install --frozen-lockfile
COPY . .
RUN NODE_OPTIONS=--max-old-space-size=2048 bun run build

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
# Aplica migrações pendentes e sobe o servidor (exec: o servidor recebe o sinal de desligar).
CMD ["sh", "-c", "node scripts/migrate.mjs && exec node .output/server/index.mjs"]
