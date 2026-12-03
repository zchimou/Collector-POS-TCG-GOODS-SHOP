FROM node:22-alpine
WORKDIR /app
COPY server/server.js server/sync-core.js server/sync-http.js server/sync-delta.js server/sync-store.js server/updates.js server/pickup-core.js server/pickups.js server/packing.js server/admin-session.js server/admin-dashboard.js server/catalog-intake.js ./
COPY server/packing-web ./packing-web
COPY server/admin-web ./admin-web
COPY server/static-pos.js server/catalog-settings.js ./
COPY pos ./pos-web
RUN mkdir -p /data
EXPOSE 3000
CMD ["node", "server.js"]
