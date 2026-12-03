# Armario

A local-first virtual wardrobe that decides what to wear, fast.

- **`app/`**: the phone app, a PWA (React + Vite + TypeScript + Tailwind). It stores everything in IndexedDB and runs
  all outfit logic on the device (`app/src/engine/`), so it works fully offline: browse the wardrobe, get outfit
  proposals by style, "¿Combina?", saved outfits and the wear history.
- **`processor/`**: a FastAPI service on the PC (Python + `uv`, NVIDIA GPU). It is only needed to process new photos:
  background removal, tagging, colors, style scores, recognizing the outfit in a mirror photo, LLM explanations and
  backups. All models run locally; photos never leave your devices.

## 1. PC setup

Requirements: Ubuntu with an NVIDIA GPU and driver, [`uv`](https://docs.astral.sh/uv/), Node.js 24,
[Ollama](https://ollama.com) (optional), [Tailscale](https://tailscale.com) (for using the phone away from home).

```sh
git clone <this repo> && cd ArmarioVirtual
cd app && npm ci && cd ..
cd processor && uv sync && cp .env.example .env && cd ..
```

Edit `processor/.env`:
- `ARMARIO_PUBLIC_URL` / `ARMARIO_APP_URL`: the processor's Tailscale HTTPS address and the app's address
  (they go into connection codes, see "Sharing with family").
- `ARMARIO_ALLOWED_ORIGINS`: every origin the app is opened from, comma-separated. For example
  `https://<user>.github.io,https://<pc-name>.<tailnet>.ts.net,http://localhost:5173,http://localhost:4173`.

Models download into `processor/data/models/` on first use (nothing goes to `~/.cache`):

| Model | Used for | Size |
|---|---|---|
| BiRefNet (`birefnet-general`, via rembg) | background removal | ~0.9 GB |
| `Marqo/marqo-fashionSigLIP` | tagging, style scores, matching | ~0.8 GB |
| `mattmdjaga/segformer_b2_clothes` | finding clothes in mirror photos | ~0.1 GB |
| `sayeed99/segformer-b3-fashion` | telling an open jacket from the top under it in mirror photos | ~0.2 GB |
| `zhengchong/CatVTON` (mix-48k-1024 attention) + `stable-diffusion-v1-5/stable-diffusion-inpainting` (UNet fp16) + `stabilityai/sd-vae-ft-mse` | virtual try-on | ~2.2 GB |
| `qwen3:8b` (Ollama) | Spanish outfit explanations (optional) | ~5.2 GB |

```sh
ollama pull qwen3:8b      # optional: without it the app keeps its own template explanations
```

Models load on the first request and are released from VRAM after `ARMARIO_MODEL_IDLE_SECONDS` (default 600).
While loaded they use about 10 GB of VRAM (`ARMARIO_REMBG_GPU_MEM_GB` caps background removal).
Measured on an RTX 4090 with a 12 MP photo: ~0.55 s per item, ~8.5 s for the first one (model loading).
Try-on: ~5.3 s per garment at 1024x768 (30 steps, fp16), ~8 s the first time, ~4 GB of VRAM.

Licenses: CatVTON's weights are CC BY-NC-SA 4.0 (personal, non-commercial use only); Stable Diffusion 1.5 inpainting is
CreativeML OpenRAIL-M. `armario_processor/tryon.py` re-implements CatVTON's inference loop (Chong et al. 2024,
arXiv:2407.15886) and builds the repaint mask from the ATR parser instead of DensePose + SCHP.

## 2. Running

```sh
make dev         # app (Vite, :5173) + processor (FastAPI, :8000), both with reload
make preview     # production build of the app on :4173 (service worker enabled)
make processor   # processor alone, no reload (pair it with `make preview` or GitHub Pages)
make test        # Vitest (engine and app) + pytest (processor; includes a GPU test when CUDA is available)
cd app && npm run e2e   # Playwright with the system Chrome: upload queue + full offline test
```

To start the processor automatically (systemd user service, listens on 127.0.0.1 only):

```sh
make service-install           # then: make service-logs
loginctl enable-linger $USER   # optional: keep it running while you are logged out
```

## 3. Reaching the PC from the phone (Tailscale)

The app is served over HTTPS (GitHub Pages or Tailscale), and an HTTPS page can only call an HTTPS processor.
`tailscale serve` gives the PC a valid HTTPS certificate inside your tailnet. Install Tailscale on the PC and the
phone and log in with the same account, then on the PC:

```sh
make processor
tailscale serve --bg --https=8443 8000      # https://<pc-name>.<tailnet>.ts.net:8443 -> processor
tailscale serve status                      # prints the URL
```

In the app, Ajustes → PC: paste your connection code (`make user-code NAME=<you>`) and press "Conectar".
It should say "Conectado como <you>".

To serve the app itself from the PC instead of GitHub Pages (useful while developing):

```sh
make preview
tailscale serve --bg 4173                   # https://<pc-name>.<tailnet>.ts.net -> app
```

To stop: `tailscale serve --https=8443 off`, or `tailscale serve reset` for everything.

On the same Wi-Fi without Tailscale you can use `http://<pc-lan-ip>:4173` with the processor at
`http://<pc-lan-ip>:8000`. Plain HTTP disables the service worker, so you cannot install the app or use it offline that way.

## 4. Deploying the app to GitHub Pages

`.github/workflows/deploy.yml` type-checks, tests and builds `app/` with the base path `/<repo>/`, then publishes it
on every push to `main` that touches `app/` (or by hand from the Actions tab).

1. Push the repo to GitHub.
2. Settings → Pages → Source: **GitHub Actions**.
3. Push to `main`. The app is at `https://<user>.github.io/<repo>/`.
4. Add `https://<user>.github.io` to `ARMARIO_ALLOWED_ORIGINS` and restart the processor.

If Chrome on Android asks for permission to access devices on your local network when connecting to the PC, allow it.

## 5. Installing the app on the phone

Open the app URL (GitHub Pages or `https://<pc-name>.<tailnet>.ts.net`) once while online, then:

- **iPhone (Safari)**: Share button → **Añadir a pantalla de inicio** → Añadir. Open it from the home screen icon.
  Only Safari can install apps on iOS.
- **Android (Chrome)**: menu ⋮ → **Instalar aplicación** (or **Añadir a pantalla de inicio**). Chrome may also offer
  an install banner.

After the first load the app works offline. Updates download in the background and apply the next time you open the app.

Each address is a separate app with its own data: `…github.io/<repo>/` and `…ts.net` do not share the wardrobe.
To move it, use Ajustes → Exportar .zip on one and Importar .zip on the other.

## 6. Sharing with family

Each phone has its own wardrobe (data never leaves that phone except its own backups). They share your PC:

```sh
make user-add NAME=mama        # prints the app URL and a connection code (armario:...)
make users                     # list
make user-remove NAME=mama     # revoke
```

1. Share the PC with them in Tailscale (admin console → Machines → your PC → Share), or invite them to your tailnet.
   They install the Tailscale app and log in.
2. They open the app URL, install it (section 5) and paste the connection code in Ajustes → PC.
3. Tailscale only needs to be on when adding clothes or mirror photos; browsing and outfit proposals work offline.

If the installed app says "PC no disponible" while the same address works in Safari (iPhone): turn off
"Limitar rastreo de dirección IP" (Wi-Fi network and Datos móviles) and iCloud Relay privado, make sure the Tailscale
app is connected with "Use Tailscale DNS" on, then close the app completely and open it again (twice, so it picks up
updates). The `*.ts.net` name only resolves through Tailscale's DNS. The message in brackets is the browser's reason.

Each person gets their own token and their own backup folder (`processor/data/backups/<name>/`, last 10 each).
Photos are processed one at a time on the GPU.

## 7. Data and backups

- Everything lives on the phone (IndexedDB). On the first run the app asks the browser for persistent storage;
  Ajustes shows whether it was granted. On iOS it is usually granted once the app is installed on the home screen.
- When the PC is reachable, the app pushes a full snapshot (data + images + styles) to
  `processor/data/backups/<name>/` every 6 h and the PC keeps the last 10 per person.
- Ajustes → Restaurar desde el PC lists that person's backups on the PC (date, items, outfits, days) and restores one.
- Ajustes → Exportar / Importar .zip for manual copies. Importing or restoring replaces all data on the phone.
- Weather (optional, Ajustes → Tiempo): the phone asks Open-Meteo (free, no key) for the day's low/high with the
  location rounded to ~10 km, once a day. It is the only call to a service outside your devices; no photos or wardrobe
  data are sent.

## Processor API

All endpoints except `/health` require a user's token in `X-Armario-Token` once any user exists. CORS only allows
`ARMARIO_ALLOWED_ORIGINS`.

| Endpoint | Body | Returns |
|---|---|---|
| `GET /health` | | status, token check, loaded models |
| `POST /process` | multipart `item_id` (UUID), `photo`, optional `styles` JSON and `items` JSON `[{id, category}]` (to report `similar`, possible duplicates), optional `keep=false` ("¿Me lo compro?": nothing stored) | cutout + thumbnail (WebP), category, subcategory, colors, pattern, formality, seasons, warmth, style scores, confidences |
| `POST /rescore` | `{styles, item_ids}` | new style scores from stored embeddings (no images) |
| `POST /explain` | up to 5 outfits as JSON (no images) | Spanish explanations from Ollama; only ids that were sent are accepted |
| `POST /tryon` | multipart `person` (full-body photo), 1-3 `garments` (cutouts) and `categories` JSON (top, knitwear, outerwear, bottom) | the person wearing them (JPEG, base64), applied bottoms, then tops, then outerwear; nothing is stored |
| `POST /split` | multipart `photo` with several garments laid out apart | one JPEG crop per garment (background kept) + its box, in reading order; each is then sent to `/process` |
| `POST /identify` | multipart `photo` (mirror photo), `items` JSON `[{id, category}]`, optional `new_ids` (UUIDs) and `styles` | wardrobe candidates per body region; a region that matches nothing well (< 0.6) also returns a processed new item (`proposal`) using one of `new_ids` |
| `POST /backup` | multipart `snapshot` (.zip) | stored in `processor/data/backups/` |
| `GET /backups` | | the caller's backups, newest first, with item/outfit/day counts |
| `GET /backups/{name}` | | download one of the caller's backups |
