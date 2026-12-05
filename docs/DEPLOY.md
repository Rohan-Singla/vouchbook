# Deploying Vouchbook for $0

Two free hosts:

| Piece | Where | Why there |
| -- | -- | -- |
| `apps/web` (the app) and `apps/docs` (the docs site) | **Vercel Hobby**, two projects | Free, built for Next.js, installs with Bun from `bun.lock` |
| API, indexer, projector, keeper, Postgres, ClickHouse, Valkey, Redpanda | **One Oracle Cloud Always Free VM** (Arm, Ubuntu) | The services run all the time and need the data stack next to them; no free host runs that many always-on processes except a free VM |
| HTTPS for the API | **Caddy** on the VM, with a free `sslip.io` hostname | Automatic Let's Encrypt certificate, no domain to buy |

Limits checked against the providers' docs on 2026-12-05:

- **Oracle Always Free:** Ampere A1 Arm shape, 2 OCPUs and 12 GB of memory in total, 200 GB of block storage, 10 TB a month outbound. Oracle may reclaim an Always Free VM that stays idle for 7 days: under 20% CPU (95th percentile), network and memory. The keeper and indexer poll every few seconds, but idle here means under 20% of the machine, so watch for Oracle's idle notice email.
- **Vercel Hobby:** free, 100 GB a month of fast data transfer, 1M function invocations, 4 active CPU hours, 100 deployments a day. Going over pauses the feature for 30 days instead of billing.
- **sslip.io / nip.io:** a hostname like `api.140-238-1-2.sslip.io` resolves to that IP and can get a Let's Encrypt certificate through the HTTP-01 challenge, which Caddy does on its own.

Not verified, but worth knowing:

- Oracle asks for a card at sign-up to verify identity.
- Free Arm capacity in popular regions is often "out of host capacity". Retry, or pick a less busy home region at sign-up. The home region cannot be changed later.

## 1. The VM

1. **Create the instance.** Sign up at cloud.oracle.com. Create a Compute instance with shape `VM.Standard.A1.Flex`, 2 OCPUs, 12 GB, the Ubuntu 24.04 image, a 100 GB boot volume, and your SSH key.
2. **Open the web ports at Oracle's network level.** In the instance's VCN, open **Networking > Security List** and add ingress rules for TCP 80 and 443 from `0.0.0.0/0`. Do not open 5432, 6379, 8123, 9644 or 19092. Those ports are bound to `127.0.0.1` in `infra/docker-compose.yml` anyway.
3. **Install the software on the VM** (`ssh ubuntu@<ip>`):

   ```bash
   sudo apt update && sudo apt install -y docker.io docker-compose-v2 git caddy
   sudo usermod -aG docker ubuntu && newgrp docker
   curl -fsSL https://bun.sh/install | bash && source ~/.bashrc
   # Oracle's Ubuntu image also blocks ports with iptables; open 80 and 443 there too
   # (unverified on the 24.04 image: if netfilter-persistent is missing, apt install iptables-persistent).
   sudo iptables -I INPUT 6 -p tcp --dport 80 -j ACCEPT
   sudo iptables -I INPUT 6 -p tcp --dport 443 -j ACCEPT
   sudo netfilter-persistent save
   ```

4. **Get the code onto the VM.** The repo is private, so either make it public first or use a GitHub deploy key:

   ```bash
   git clone https://github.com/Rohan-Singla/backtaker.git ~/backtake && cd ~/backtake && bun install
   ```

5. **Copy the secrets from your laptop.** They are not in git, and they must never be.

   ```bash
   # run on the laptop
   scp infra/.env ubuntu@<ip>:~/backtake/infra/.env
   scp services/api/.env services/indexer/.env services/projector/.env services/keeper/.env ubuntu@<ip>:/tmp/
   scp keys/curator.json ubuntu@<ip>:~/backtake/keys/curator.json
   ssh ubuntu@<ip> 'cd ~/backtake && for s in api indexer projector keeper; do mv /tmp/$s.env services/$s/.env 2>/dev/null; done'
   ```

   `scp` keeps only the file name, so check that each `.env` landed in its own service folder. The values that change from local dev are listed in step 3.

6. **Start the data stack and create the tables.** The four images are expected to have Arm builds; this is unverified, so check that `docker compose` pulls them without a platform error.

   ```bash
   cd ~/backtake
   docker compose -f infra/docker-compose.yml up -d --wait
   bun run migrate
   ```

   The databases start empty. The indexer rebuilds every market's history from chain on its first pass. Review requests, hides, comments and feedback live only in Postgres. To carry them over, run `pg_dump` on the laptop and `psql` on the VM, or simply hide the test markets again on the new site.

## 2. Run the four services under systemd

`/etc/systemd/system/vouchbook@.service`:

```ini
[Unit]
Description=Vouchbook %i
After=docker.service
Requires=docker.service

[Service]
User=ubuntu
WorkingDirectory=/home/ubuntu/backtake/services/%i
ExecStart=/home/ubuntu/.bun/bin/bun run start
Restart=always
RestartSec=5
Environment=KEEPER_ID=vm1

[Install]
WantedBy=multi-user.target
```

```bash
sudo systemctl daemon-reload
sudo systemctl enable --now vouchbook@api vouchbook@indexer vouchbook@projector vouchbook@keeper
journalctl -u vouchbook@keeper -f      # look for "keeper up"
```

- Bun reads each service's `.env` from its working directory.
- `KEEPER_ID` gives the keeper a stable lease owner across restarts. Only the keeper reads it.
- **Stop the keeper on the laptop first.** Two keepers sharing one curator key fight over leases.

## 3. HTTPS for the API

Write `/etc/caddy/Caddyfile`, using the VM's public IP with dashes:

```
api.140-238-1-2.sslip.io {
	reverse_proxy localhost:4000
}
```

```bash
sudo systemctl reload caddy
curl https://api.140-238-1-2.sslip.io/health      # {"ok":true}
```

Caddy gets the certificate on the first request and proxies the `/ws` WebSocket as well.

**Env changes on the VM** (`services/api/.env`):

| Variable | Value | Why |
| -- | -- | -- |
| `TRUST_PROXY_HEADER` | `x-forwarded-for` | Behind Caddy every request comes from `127.0.0.1`. Without this setting all users share one rate-limit bucket. |
| `PROXY_SECRET` | a long random string, e.g. `openssl rand -hex 24` | Must match the web project's value. It lets the web app pass each visitor's IP, so rate limits apply per visitor |
| `ADMIN_X_IDS` | your numeric X id | Optional. Handles can be renamed; ids cannot. |

`DATABASE_URL`, `CLICKHOUSE_URL`, `REDIS_URL` and `KAFKA_BROKERS` keep their localhost values, because the data stack runs on the same machine.

**Per-visitor rate limits:** the web app reaches the API through its `/api` and `/rpc` rewrites, so the API would otherwise see Vercel's address for everyone. The app's proxy (`apps/web/src/proxy.ts`) passes the visitor's IP, which Vercel sets and clients cannot spoof, in `x-client-ip` together with `PROXY_SECRET`. The API trusts that header only when the secret matches. Without the secret, requests fall back to `TRUST_PROXY_HEADER` and then the socket address.

This was tested locally through the Next dev server. It is unverified on Vercel until the first deploy. To check, send 6 empty feedback posts through the Vercel URL: the 6th should get a 429. Then send one from another network (for example a phone on mobile data): it should get a 400, not a 429.

```bash
for i in 1 2 3 4 5 6; do curl -s -o /dev/null -w "%{http_code} " -X POST https://<app>.vercel.app/api/feedback -H 'content-type: application/json' -d '{}'; done
```

## 4. Vercel

Import the GitHub repo **twice** at vercel.com/new. Leave the build settings at their defaults; Vercel detects Next.js and Bun on its own.

**Project 1: `vouchbook` (the app).** Root Directory `apps/web`. Environment variables:

| Variable | Value |
| -- | -- |
| `API_URL` | `https://api.140-238-1-2.sslip.io` |
| `NEXT_PUBLIC_API_WS_URL` | `wss://api.140-238-1-2.sslip.io/ws` |
| `NEXT_PUBLIC_PRIVY_APP_ID` | same as local |
| `NEXT_PUBLIC_DOCS_URL` | `https://<docs project>.vercel.app/docs` |
| `PROXY_SECRET` | the same value as the API's |

**Project 2: `vouchbook-docs`.** Root Directory `apps/docs`. It needs no env variables.

`NEXT_PUBLIC_*` values are built into the page at build time. After changing one, redeploy.

## 5. Privy

In the Privy dashboard, add the app's Vercel URL (for example `https://vouchbook.vercel.app`) to the app's allowed origins. X sign-in will not work from that origin until you do. The exact menu name is not verified.

## 6. Check it end to end

1. Open the Vercel URL. Markets load, and odds update live without a refresh, which means the WebSocket works.
2. Sign in with X. Open `/create` with one of your own posts and submit it.
3. Approve it at `/admin`. Within about 15 seconds the keeper opens it; check `journalctl -u vouchbook@keeper`.
4. Place a pre-market order. It appears in Activity, which shows the indexer and projector are running.

## Fallback: no Oracle account

Run everything on the laptop as in local dev, and expose only the API with a Cloudflare quick tunnel:

```bash
cloudflared tunnel --url http://localhost:4000
```

It needs no account. Per Cloudflare's docs, a quick tunnel is for testing only: no uptime guarantee, 200 in-flight requests, and a new random hostname every time it starts. Each restart means updating the two Vercel API variables and redeploying, and the site is down whenever the laptop sleeps.
