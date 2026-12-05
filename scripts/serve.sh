#!/usr/bin/env bash
# Runs the whole backend on this machine and exposes the API through a Cloudflare tunnel, for the
# deployment where the web app is on Vercel and everything else is on a laptop (docs/DEPLOY.md).
#
#   scripts/serve.sh          start whatever is not running yet, then print the API address
#   scripts/serve.sh status   show what is running
#   scripts/serve.sh stop     stop the services and the tunnel (the data stack keeps running)
#
# With TUNNEL_NAME set (a named tunnel on your own domain, e.g. api.vouchbook.space) the API address
# never changes. Without it a quick tunnel is used, whose address changes on every start: Vercel's
# API_URL and NEXT_PUBLIC_API_WS_URL then need the printed values and a redeploy.
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
RUN="$ROOT/.serve"
SERVICES=(api matcher indexer projector keeper)
entry() { case $1 in api) echo src/index.ts ;; keeper) echo src/keeper.ts ;; *) echo src/main.ts ;; esac; }
mkdir -p "$RUN"

running() { [ -f "$RUN/$1.pid" ] && kill -0 "$(cat "$RUN/$1.pid")" 2>/dev/null; }

start_bg() { # name, working dir, command...
  local name=$1 dir=$2; shift 2
  if running "$name"; then echo "  $name already running"; return; fi
  (cd "$dir" && nohup "$@" >"$RUN/$name.log" 2>&1 & echo $! >"$RUN/$name.pid")
  echo "  $name started (log: .serve/$name.log)"
}

tunnel_url() {
  if [ -n "${TUNNEL_NAME:-}" ]; then echo "https://${TUNNEL_HOST:?set TUNNEL_HOST to the tunnel hostname}"; return; fi
  for _ in $(seq 1 30); do
    local u; u=$(grep -o 'https://[a-z0-9-]*\.trycloudflare\.com' "$RUN/tunnel.log" 2>/dev/null | head -1 || true)
    if [ -n "$u" ]; then echo "$u"; return; fi
    sleep 1
  done
  echo "tunnel address not found; see .serve/tunnel.log" >&2; return 1
}

up() {
  echo "data stack"
  docker --context orbstack info >/dev/null 2>&1 || { open -a OrbStack; until docker --context orbstack info >/dev/null 2>&1; do sleep 2; done; }
  (cd "$ROOT" && bun run infra:up >/dev/null && bun run migrate >/dev/null)
  echo "  up"

  echo "services"
  for s in "${SERVICES[@]}"; do start_bg "$s" "$ROOT/services/$s" bun "$(entry "$s")"; done
  until curl -sf localhost:4000/health >/dev/null; do sleep 1; done

  echo "tunnel"
  if [ -n "${TUNNEL_NAME:-}" ]; then
    start_bg tunnel "$ROOT" cloudflared tunnel --no-autoupdate run "$TUNNEL_NAME"
  else
    start_bg tunnel "$ROOT" cloudflared tunnel --no-autoupdate --url http://localhost:4000
  fi
  # Keep the machine from idle-sleeping for as long as the tunnel runs.
  running caffeinate || start_bg caffeinate "$ROOT" caffeinate -i -w "$(cat "$RUN/tunnel.pid")"

  local url; url=$(tunnel_url)
  echo
  echo "API is public at $url"
  if [ -z "${TUNNEL_NAME:-}" ]; then cat <<EOF

Quick tunnel: if this address is new, set these in Vercel (project backtaker) and redeploy:
  API_URL=$url
  NEXT_PUBLIC_API_WS_URL=${url/https:/wss:}/ws
EOF
  fi
}

status() {
  for s in "${SERVICES[@]}" tunnel caffeinate; do
    if running "$s"; then echo "$s: running (pid $(cat "$RUN/$s.pid"))"; else echo "$s: stopped"; fi
  done
  if running tunnel; then echo "API: $(tunnel_url)"; fi
}

stop() {
  for s in caffeinate tunnel "${SERVICES[@]}"; do
    if running "$s"; then kill "$(cat "$RUN/$s.pid")" && echo "$s stopped"; fi
    rm -f "$RUN/$s.pid"
  done
}

case "${1:-up}" in
  up) up ;;
  status) status ;;
  stop) stop ;;
  *) echo "usage: scripts/serve.sh [up|status|stop]" >&2; exit 1 ;;
esac
