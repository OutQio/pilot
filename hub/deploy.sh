#!/bin/bash
# Deploys the Pilot Hub to the iMac's `pilot` account and restarts it.
#
#   ./hub/deploy.sh
#
# Reaches the account through the existing `imac` SSH host (Cloudflare
# Access), then hops to pilot@localhost on the iMac. Only the hub's own files
# are copied; .env, tunnel.yml and the tunnel credentials stay where they are.
set -euo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
SSH=(ssh -o ConnectTimeout=20 -o HostKeyAlias=imac-pilot -o StrictHostKeyChecking=accept-new -J imac pilot@localhost)

"${SSH[@]}" 'mkdir -p ~/pilot/logs ~/pilot/tmp'
for f in server.mjs keepalive.sh; do
  "${SSH[@]}" "cat > ~/pilot/$f" < "$HERE/$f"
done

# Stop the old hub (pilot's own process only) and let keepalive start the new one.
"${SSH[@]}" 'chmod 755 ~/pilot/keepalive.sh
  pkill -u "$(id -u)" -f "$HOME/pilot/server.mjs" || true
  sleep 1
  bash ~/pilot/keepalive.sh
  sleep 2
  curl -s --max-time 5 http://127.0.0.1:4200/health; echo'
