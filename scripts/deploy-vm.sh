#!/usr/bin/env bash
# Ships the backend to the Google Cloud VM: copies the code (and the gitignored .env files and
# keypairs, which never go through GitHub), installs dependencies, runs migrations and restarts
# the services. The keeper's evidence files (the price data behind each on-chain resolution) and
# logs are written on the VM, so a deploy never overwrites or deletes them. The web app and docs
# deploy separately, on Vercel, from a push to master.
#
#   scripts/deploy-vm.sh            copy, install, migrate, restart
#   scripts/deploy-vm.sh status     what is running on the VM
#   scripts/deploy-vm.sh logs api   follow one service's log (api, indexer, projector, keeper, tunnel)
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
# user@address of the VM: VM_HOST, else the one line in scripts/.vm-host (gitignored, so the
# address stays out of the public repo).
HOST="${VM_HOST:-$(cat "$ROOT/scripts/.vm-host" 2>/dev/null || true)}"
[ -n "$HOST" ] || { echo "set VM_HOST=user@address or put it in scripts/.vm-host" >&2; exit 1; }
KEY="$HOME/.ssh/google_compute_engine"
SSH=(ssh -i "$KEY" -o UserKnownHostsFile="$HOME/.ssh/google_compute_known_hosts" "$HOST")
SERVICES="vouchbook-api vouchbook-indexer vouchbook-projector vouchbook-keeper vouchbook-tunnel"

case "${1:-deploy}" in
  status)
    "${SSH[@]}" "systemctl is-active $SERVICES | paste -sd' '; docker ps --format '{{.Names}} {{.Status}}'; curl -s localhost:4000/health"
    ;;
  logs)
    "${SSH[@]}" "journalctl -u vouchbook-${2:?which service} -f -o cat"
    ;;
  deploy)
    rsync -az --delete -e "ssh -i $KEY -o UserKnownHostsFile=$HOME/.ssh/google_compute_known_hosts" \
      --exclude node_modules --exclude .next --exclude target --exclude spikes --exclude .serve \
      --exclude graphify-out --exclude '*.tsbuildinfo' --exclude .git \
      --exclude services/keeper/evidence --exclude '*.log' \
      "$ROOT/" "$HOST:backtake/"
    "${SSH[@]}" "set -e; export PATH=\$HOME/.bun/bin:\$PATH; cd ~/backtake
      bun install --frozen-lockfile >/dev/null
      bun run migrate >/dev/null
      sudo systemctl restart $SERVICES
      sleep 5; systemctl is-active $SERVICES | paste -sd' '; curl -s localhost:4000/health; echo"
    ;;
  *)
    echo "usage: scripts/deploy-vm.sh [deploy|status|logs <service>]" >&2; exit 1
    ;;
esac
