ARG BUILD_FROM
FROM ${BUILD_FROM}

ENV S6_KEEP_ENV=1
# python3, pillow and pigz: the firmware test build (app/tools/fw/build_kc.py, only when fw_build is set)
# ffmpeg (Dec 23): the live camera from UniFi Protect (src/live.js)
RUN apk add --no-cache nodejs npm jq iputils fontconfig python3 py3-pillow pigz ffmpeg

# Geist (SIL OFL, fonts/OFL.txt) for the pictures the add-on draws (cards.js asks for it by name).
# run.sh logs whether fontconfig sees it.
COPY fonts/ /usr/share/fonts/geist/
RUN fc-cache -f || true

WORKDIR /app
COPY app/package.json app/package-lock.json ./
RUN npm ci --omit=dev --no-audit --no-fund && npm cache clean --force
COPY app/src ./src
COPY app/sim ./sim
COPY app/tools ./tools
COPY app/assets ./assets
# Mode "ours" serves Kevin's Bedroom (src/room.js) in place of the upstream living-room interface (src/ui.js).
# The build fails if upstream's brain.js no longer imports ui.js the way this patch expects.
RUN grep -q "from './ui.js'" src/brain.js \
 && sed -i "s#from './ui.js'#from './room.js'#" src/brain.js \
 && grep -q "from './room.js'" src/brain.js
COPY run.sh /run.sh
RUN chmod +x /run.sh && ln -s /data /app/data

CMD [ "/run.sh" ]
