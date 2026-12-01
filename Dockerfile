FROM node:22-alpine
WORKDIR /app
COPY package*.json ./
RUN npm install --omit=dev
COPY . .
ENV PORT=8080
ENV DB_PATH=/app/data/easy-shooter.db
VOLUME /app/data
EXPOSE 8080
CMD ["node", "server/index.js"]
