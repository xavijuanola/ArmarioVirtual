# Armario

Local-first virtual wardrobe PWA (`app/`) with a local AI processing service on the PC (`processor/`, Phase 2).

## Development

```sh
make dev         # app (Vite, 0.0.0.0:5173) + processor (FastAPI, 0.0.0.0:8000) with reload
make test        # Vitest (app) + pytest (processor, includes a GPU test if CUDA is available)
make preview     # production build + vite preview on 0.0.0.0:4173
make processor   # processor alone, no reload (pair it with `make preview`)
cd app && npm run e2e   # Playwright (system Chrome): upload queue against the real processor
```

## Processor (PC)

Needs `uv` and an NVIDIA GPU (works on CPU too, slowly).

```sh
cd processor
uv sync                      # Python deps (torch CUDA 12.6 wheels, rembg, open_clip)
cp .env.example .env         # set ARMARIO_TOKEN and ARMARIO_ALLOWED_ORIGINS
```

Model weights download on first use into `processor/data/models/` (~1.8 GB: BiRefNet via rembg + Marqo/marqo-fashionSigLIP).
Embeddings are stored in `processor/data/embeddings.sqlite`. Models are released from VRAM after
`ARMARIO_MODEL_IDLE_SECONDS` (default 600) without requests. While loaded they use ~10 GB of VRAM
(background removal is capped by `ARMARIO_REMBG_GPU_MEM_GB`).

Endpoints:
- `GET /health`
- `POST /process` (multipart: `item_id` UUID, `photo`, optional `styles` JSON)
- `POST /rescore` (`{styles, item_ids?}`): new style scores from stored embeddings, no images
- `POST /explain` (up to 5 outfits as JSON, no images): Spanish explanations from Ollama; only ids that were sent are accepted
- `POST /identify` (multipart `photo` + `items` JSON): mirror photo -> candidate wardrobe items per body region (clothes segmentation with `mattmdjaga/segformer_b2_clothes`, ~110 MB, downloaded on first use)
- `POST /backup` (multipart `snapshot` .zip): kept in `processor/data/backups/` (newest `ARMARIO_MAX_BACKUPS`, default 10)

Explanations need Ollama with the model from `ARMARIO_OLLAMA_MODEL` (default `qwen3:8b`, ~5.2 GB):

```sh
ollama pull qwen3:8b
```

Without Ollama the app keeps its own template explanations.
If `ARMARIO_TOKEN` is set, requests must send it as the `X-Armario-Token` header (set it in the app under Ajustes → PC).

Measured on an RTX 4090 with a 12 MP photo: ~0.55 s per item with models loaded; ~8.5 s for the first item
(includes loading both models).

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

**Processor over Tailscale.** An HTTPS page can only call an HTTPS processor, so expose it on its own HTTPS port:

```sh
make processor                        # terminal 3
tailscale serve --bg --https=8443 8000
```

Then in the app, Ajustes → PC: `https://<pc-name>.<tailnet>.ts.net:8443` + the token from `processor/.env`.
Add the page's origin (e.g. `https://<pc-name>.<tailnet>.ts.net`) to `ARMARIO_ALLOWED_ORIGINS`.
Over plain-HTTP LAN use `http://<pc-lan-ip>:8000` instead (and add `http://<pc-lan-ip>:4173` to the allowed origins).
