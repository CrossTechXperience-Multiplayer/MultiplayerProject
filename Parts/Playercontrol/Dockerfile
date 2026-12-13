# Build stage: install, typecheck, test, build all packages.
FROM node:22-alpine AS build
WORKDIR /app
COPY package.json package-lock.json ./
COPY packages/shared/package.json packages/shared/
COPY packages/server/package.json packages/server/
COPY packages/controller/package.json packages/controller/
COPY packages/display/package.json packages/display/
RUN npm ci
COPY . .
RUN npm run typecheck && npm test && npm run build

# Runtime stage: bundled server + static pages only (no node_modules needed).
FROM node:22-alpine
WORKDIR /app
ENV NODE_ENV=production CERT_DIR=/app/certs HIGHSCORE_FILE=/app/data/highscores.json
COPY --from=build /app/packages/server/dist packages/server/dist
COPY --from=build /app/packages/controller/dist packages/controller/dist
COPY --from=build /app/packages/display/dist packages/display/dist
RUN mkdir -p /app/certs /app/data && chown node:node /app/certs /app/data
USER node
EXPOSE 8443
CMD ["node", "packages/server/dist/index.js"]
