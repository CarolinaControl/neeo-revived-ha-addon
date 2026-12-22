#!/bin/sh
# Settings from the add-on options; Home Assistant through the Supervisor proxy.
O=/data/options.json
export NEEO_BRAIN_IP="$(jq -r .brain_ip $O)"
export NEEO_PUBLIC_HOST="$(jq -r .public_host $O)"
export NEEO_UI_OPTIONS="$(jq -r '.ui_options // ""' $O)"
export HA_URL="http://supervisor/core"
export HA_TOKEN="$SUPERVISOR_TOKEN"
mkdir -p /data/brain
jq -r .mode $O > /data/brain/mode
# firmware test remote (NEEO Revived, Dec 22): which patched build, and the one remote "<address> <serial>" it is for
# fw_build makes the build (and checks it); only fw_serve then offers it, and only to that remote
jq -r '.fw_build // "off"' $O > /data/brain/fw-build
if [ "$(jq -r '.fw_serve // false' $O)" = "true" ]; then cp /data/brain/fw-build /data/brain/fw-patch; else echo off > /data/brain/fw-patch; fi
jq -r '.fw_remote // ""' $O > /data/brain/fw-remote
echo "[run] firmware build $(cat /data/brain/fw-build), offered: $(cat /data/brain/fw-patch), test remote '$(cat /data/brain/fw-remote)'"
echo "[run] fonts: $( (fc-list 2>/dev/null | grep -c Geist) || echo none) Geist faces"
echo "[run] brain $NEEO_BRAIN_IP, public host $NEEO_PUBLIC_HOST, mode $(cat /data/brain/mode)"
exec node /app/src/server.js
