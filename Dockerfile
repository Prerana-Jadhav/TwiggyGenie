FROM node:24-bookworm-slim
WORKDIR /app
COPY package*.json ./
RUN npm ci --omit=dev
COPY src ./src
COPY public ./public
COPY data ./data
ENV HOST=0.0.0.0 PORT=3100 DATA_DIR=/app/storage
RUN mkdir -p /app/storage && chown -R node:node /app
USER node
EXPOSE 3100
VOLUME ["/app/storage"]
CMD ["node", "src/server.js"]
