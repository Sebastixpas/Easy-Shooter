FROM node:22-alpine
WORKDIR /app
COPY package*.json ./
RUN npm install --omit=dev
COPY server ./server
COPY shared ./shared
COPY public ./public
ENV NODE_ENV=production
# En Railway el puerto lo asigna la plataforma (PORT). La base de datos va en un Volume montado en /data.
ENV DB_PATH=/data/warpath.db
EXPOSE 8080
CMD ["node", "server/index.js"]
