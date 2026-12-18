ARG BUILD_FROM
FROM ${BUILD_FROM}

ENV S6_KEEP_ENV=1
RUN apk add --no-cache nodejs npm jq iputils

WORKDIR /app
COPY app/package.json app/package-lock.json ./
RUN npm ci --omit=dev --no-audit --no-fund && npm cache clean --force
COPY app/src ./src
COPY app/sim ./sim
COPY app/tools ./tools
COPY run.sh /run.sh
RUN chmod +x /run.sh && ln -s /data /app/data

CMD [ "/run.sh" ]
