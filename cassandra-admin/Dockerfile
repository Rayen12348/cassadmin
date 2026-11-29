# CassAdmin — image de l'application web
# docker-cli est nécessaire pour le Labo de pannes et nodetool (via le socket Docker de l'hôte).
FROM node:22-alpine
RUN apk add --no-cache docker-cli
WORKDIR /app
COPY package*.json ./
RUN npm ci --omit=dev --no-fund --no-audit
COPY server.js seed.js exemple-import-produits.csv ./
COPY public ./public
ENV HOST=0.0.0.0 PORT=8088
EXPOSE 8088
CMD ["node", "server.js"]
