# Pilot Hub

The small server on the iMac that upscales product photos with
[Upscayl](https://github.com/upscayl/upscayl) when the extension's
**تكبير الصور بدقة أعلى** switch is on.

```
Team's Chrome ──► Cloudflare (pilot.ranin.dpdns.org) ──► tunnel "pilot" ──► Pilot Hub 127.0.0.1:4200 ──► Upscayl (M1 GPU)
```

## Where it runs

| | |
|---|---|
| Machine | The iMac (`ssh imac`), shared with Biteora production and Ranin |
| macOS user | **`pilot`**, a standard (non-admin) account. It can't read ali's files. |
| Folder | `/Users/pilot/pilot/`: `server.mjs`, `keepalive.sh`, `.env` (team key, chmod 600), `tunnel.yml`, `tunnel-credentials.json`, `logs/`, `tmp/` |
| Port | `127.0.0.1:4200`, local only. The tunnel is the only way in. |
| Tunnel | `pilot` → `https://pilot.ranin.dpdns.org`: a CNAME named `pilot` in the `ranin.dpdns.org` zone (Cloudflare dashboard). That free domain is renewed yearly with Ranin in the DigitalPlat dashboard. |
| Upscayl | `/Applications/Upscayl.app` 2.15.0. The hub calls its `upscayl-bin` CLI directly. |
| Start-up | `pilot`'s crontab runs `keepalive.sh` at boot and every 5 minutes |

## Rules (shared machine)

- **Never touch Biteora** (`price-monitor`, `price-monitor-staging`, its tunnel,
  `~ali/.cloudflared/config.yml`) **or Ranin.** Pilot doesn't use ali's PM2 at all.
- Stop or restart processes only as `pilot`, and only by exact match
  (`pkill -u "$(id -u)" -f "$HOME/pilot/server.mjs"`). Never `pm2 … all`, `kill`
  by name, or anything run as ali.
- **Pilot never uses the biteora.com domain.** Its only DNS record is the
  `pilot` CNAME in the `ranin.dpdns.org` zone, edited in the Cloudflare
  dashboard; leave Ranin's own records (`@`, `www`) alone. Don't run
  `cloudflared tunnel route dns` for Pilot: the login cert on the iMac belongs
  to biteora.com, so that command can only create names there (and without
  `--config` it targets Biteora's tunnel).

## API

| | |
|---|---|
| `GET /health` | `{ status, version, upscayl, queue }`, plus `keyValid` when you send `x-pilot-key` |
| `POST /v1/upscale?quality=fast\|best&maxDim=2000` | Header `x-pilot-key`. Body: the raw JPEG/PNG/WebP (≤ 8 MB). Returns JPEG, or PNG when the source has transparency. Headers `X-Pilot-From`, `X-Pilot-To`, `X-Pilot-Model`. |

Errors: `401` wrong key · `413` over 8 MB · `415` not an image · `422` already
big (over 1600 px fast / 1200 px best) · `429` queue full · `504` took over 95 s.

One job at a time. Speeds on the M1: 400 px ≈ 1 s on fast, 300 px ≈ 5 s on best.
Big inputs are refused so one job always finishes inside Cloudflare's 100 s limit.

## Deploy a change

```bash
./hub/deploy.sh
```

This copies `server.mjs` and `keepalive.sh` to the pilot account, restarts the
hub and prints `/health`. `.env`, `tunnel.yml` and the credentials are never
overwritten.

## Logs and checks

```bash
ssh -J imac pilot@localhost 'tail -50 ~/pilot/logs/hub.log'
ssh -J imac pilot@localhost 'tail -30 ~/pilot/logs/tunnel.log ~/pilot/logs/keepalive.log'
curl -s https://pilot.ranin.dpdns.org/health
```

- `530` / `1033` from Cloudflare: the tunnel isn't connected. Keepalive restarts
  it within 5 minutes; check `tunnel.log`.
- `502`: the tunnel is up but the hub isn't. Check `hub.log`.

## Team key

The key is in `/Users/pilot/pilot/.env` (`PILOT_KEY=…`), and a copy is in
`.env.hub` at the repo root on the admin's Mac (git-ignored). Each team member
pastes it once into **Settings → تكبير الصور — Pilot Hub**.

To rotate it: write a new value into the iMac's `.env`, run `./hub/deploy.sh`,
then update `.env.hub` and everyone's Settings.

## Licence

Upscayl is AGPL-3.0. The hub runs it unmodified as a separate program for
internal team use. If Pilot is ever offered to other stores as a service,
review the licence first.
