FROM node:22-bookworm-slim
WORKDIR /app
COPY package.json ./
RUN npm install --omit=dev --no-audit --no-fund
COPY server.mjs protocol.mjs ./
ENV PORT=8080 AUTH_DIR=/data
CMD ["node","server.mjs"]
