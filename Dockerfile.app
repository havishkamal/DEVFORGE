FROM node:24-bookworm-slim
ENV NODE_ENV=production PORT=3000 DEVFORGE_DATA_DIR=/srv/devforge/data
WORKDIR /srv/devforge
RUN apt-get update && apt-get install -y --no-install-recommends tar ca-certificates \
  && rm -rf /var/lib/apt/lists/*
COPY package.json ./package.json
COPY shared ./shared
COPY tools ./tools
COPY app ./app
RUN useradd --system --uid 10001 --create-home devforge \
  && mkdir -p /srv/devforge/tmp /srv/devforge/data \
  && chown -R devforge:devforge /srv/devforge
USER devforge
VOLUME ["/srv/devforge/data"]
EXPOSE 3000
CMD ["node", "app/server.js"]
