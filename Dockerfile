FROM node:22-alpine
WORKDIR /app
COPY server/package*.json server/
RUN cd server && npm ci --omit=dev
COPY server server
COPY web/dist web/dist
ENV NODE_ENV=production PORT=8080
EXPOSE 8080
CMD ["node", "server/src/index.js"]
