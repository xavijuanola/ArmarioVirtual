# Armario

Local-first virtual wardrobe PWA (`app/`) with a local AI processing service on the PC (`processor/`, Phase 2).

## Development

```sh
make dev       # Vite dev server on 0.0.0.0:5173
make test      # Vitest
make preview   # production build + vite preview on 0.0.0.0:4173
```

## Testing on the phone

**Same Wi-Fi (plain HTTP):** run `make preview` and open `http://<pc-lan-ip>:4173` on the phone.
Plain HTTP is not a secure context, so the service worker (offline/install) is disabled there; the rest of the app works.

**Via Tailscale (HTTPS, recommended):** with Tailscale running on both the PC and the phone:

```sh
make preview                 # terminal 1
tailscale serve --bg 4173    # terminal 2: proxies https://<pc-name>.<tailnet>.ts.net -> localhost:4173
tailscale serve status       # shows the HTTPS URL
tailscale serve reset        # stop serving
```

Open the `https://<pc-name>.<tailnet>.ts.net` URL on the phone. Vite accepts `*.ts.net` hosts (`allowedHosts` in `app/vite.config.ts`).
