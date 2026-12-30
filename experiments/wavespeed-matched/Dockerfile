FROM node:22-bookworm-slim
WORKDIR /app
COPY package.json ./
RUN npm install --omit=dev --ignore-scripts --no-audit --no-fund
COPY server.cjs fixture.jpg ./
ENV PORT=8000
EXPOSE 8000
USER node
CMD ["node","server.cjs"]
