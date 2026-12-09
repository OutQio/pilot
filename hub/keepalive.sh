#!/bin/bash
# Pilot keepalive — run from the `pilot` user's crontab at boot and every
# 5 minutes. Starts the hub and its tunnel when either isn't running.
#
# Why cron and not launchd or PM2? The pilot account never logs in to the
# desktop, and user LaunchAgents only run inside a desktop session; cron runs
# for every user regardless. It also keeps Pilot out of ali's PM2, so nothing
# here can restart or save Biteora's processes. pgrep is limited to this
# user's own processes for the same reason.
set -u
DIR="$HOME/pilot"
NODE=/usr/local/bin/node
CF="$HOME/bin/cloudflared"
ME="$(id -u)"
mkdir -p "$DIR/logs" "$DIR/tmp"
cd "$DIR" || exit 1

stamp() { date '+%F %T'; }

# Roll logs at 5 MB, keeping one old copy.
for f in logs/hub.log logs/tunnel.log logs/keepalive.log; do
  if [ -f "$f" ] && [ "$(stat -f%z "$f")" -gt 5000000 ]; then mv -f "$f" "$f.1"; fi
done

if ! pgrep -u "$ME" -f "$DIR/server.mjs" >/dev/null; then
  nohup "$NODE" "$DIR/server.mjs" </dev/null >>logs/hub.log 2>&1 &
  echo "$(stamp) started hub" >>logs/keepalive.log
fi

if [ -f "$DIR/tunnel.yml" ] && ! pgrep -u "$ME" -f "config $DIR/tunnel.yml run" >/dev/null; then
  nohup "$CF" tunnel --no-autoupdate --config "$DIR/tunnel.yml" run </dev/null >>logs/tunnel.log 2>&1 &
  echo "$(stamp) started tunnel" >>logs/keepalive.log
fi
