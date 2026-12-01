FROM node:24-alpine
WORKDIR /app
COPY package.json ./
COPY server ./server
COPY public ./public
RUN mkdir -p /app/data
VOLUME ["/app/data"]
EXPOSE 7100
CMD ["node", "server/index.js"]
