# ---- build ----
FROM node:22-slim AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY . .
RUN npm run build

# ---- runtime (somente dependências de produção) ----
FROM node:22-slim
ENV NODE_ENV=production
# O Node não enxerga o limite de memória do Cloud Run (1 GiB) e adiava a coleta de lixo até a instância ser derrubada.
ENV NODE_OPTIONS=--max-old-space-size=512
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --no-audit --no-fund && npm cache clean --force
COPY --from=build /app/dist ./dist
COPY --from=build /app/dist-server ./dist-server
COPY --from=build /app/server/fixtures ./server/fixtures
COPY --from=build /app/server/agente/especificacao.md ./server/agente/especificacao.md
USER node
EXPOSE 8080
CMD ["node", "dist-server/index.mjs"]
