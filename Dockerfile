# One container for the API and the web app.
# Stage 1 builds the web app, so the image can be built straight from GitHub (web/dist is not committed).
FROM node:22-alpine AS web
WORKDIR /web
COPY web/package*.json ./
RUN npm ci
COPY web ./
RUN npm run build

# Stage 2: the API, serving the built web app from the same address.
FROM node:22-alpine
WORKDIR /app
ENV NODE_ENV=production PORT=8080
COPY server/package*.json server/
RUN cd server && npm ci --omit=dev
COPY server/src server/src
COPY --from=web /web/dist web/dist
USER node
EXPOSE 8080
CMD ["node", "server/src/index.js"]
