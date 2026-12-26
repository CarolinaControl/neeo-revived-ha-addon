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
# Dec 23: the remotes Home Assistant gets as MQTT devices, and the docked screen's settings (kc2)
export NEEO_HA_REMOTES="$(jq -r '.ha_remotes // ""' $O)"
export NEEO_DOCK_BRIGHTNESS="$(jq -r '.dock_brightness // "15-60"' $O)"
export NEEO_DOCK_NIGHT="$(jq -r '.dock_night // "23:00-06:30"' $O)"
export NEEO_WEATHER="$(jq -r '.weather // ""' $O)"
# Dec 23: UniFi Protect for the live camera (a local View Only user; the password never goes into the log)
export NEEO_PROTECT_HOST="$(jq -r '.protect_host // ""' $O)"
export NEEO_PROTECT_USER="$(jq -r '.protect_user // ""' $O)"
export NEEO_PROTECT_PASSWORD="$(jq -r '.protect_password // ""' $O)"
export NEEO_PROTECT_FINGERPRINT="$(jq -r '.protect_fingerprint // ""' $O)"
echo "[run] UniFi Protect: ${NEEO_PROTECT_HOST:-off} as ${NEEO_PROTECT_USER:-nobody}, password $( [ -n "$NEEO_PROTECT_PASSWORD" ] && echo set || echo 'not set' )"
# Dec 26: a build with its own version (kc3) installs itself on the dock (src/fwself.js) unless this is false
export NEEO_FW_SELF="$(jq -r 'if .fw_self_install == false then "off" else "on" end' $O)"
# Dec 26: the look (dark, light, or auto: light while the sun is up) and the weather line on the Rooms screen
export NEEO_THEME="$(jq -r '.theme // "dark"' $O)"
export NEEO_HOME_WEATHER="$(jq -r 'if .home_weather == false then "off" else "on" end' $O)"
echo "[run] Home Assistant devices: '$NEEO_HA_REMOTES'; dock brightness $NEEO_DOCK_BRIGHTNESS, night '$NEEO_DOCK_NIGHT'"
echo "[run] fonts: $( (fc-list 2>/dev/null | grep -c Geist) || echo none) Geist faces"
echo "[run] brain $NEEO_BRAIN_IP, public host $NEEO_PUBLIC_HOST, mode $(cat /data/brain/mode)"
exec node /app/src/server.js
