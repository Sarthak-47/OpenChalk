# OpenChalk web app
FROM node:24-slim AS build
WORKDIR /app
ENV NEXT_TELEMETRY_DISABLED=1 OPENCHALK_STANDALONE=1
COPY package.json package-lock.json .npmrc ./
COPY apps/web/package.json apps/web/
RUN npm ci
COPY apps/web apps/web
RUN npm run build

FROM node:24-slim
WORKDIR /app
# 0.0.0.0 is inside the container; docker-compose.yml publishes the port on this computer only.
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1 OPENCHALK_DATA_DIR=/data PORT=3000 HOSTNAME=0.0.0.0
COPY --from=build /app/apps/web/.next/standalone ./
COPY --from=build /app/apps/web/.next/static ./apps/web/.next/static
COPY --from=build /app/apps/web/public ./apps/web/public
VOLUME /data
EXPOSE 3000
CMD ["node", "apps/web/server.js"]
