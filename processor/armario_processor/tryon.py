"""Virtual try-on: put a garment (its product photo / cutout) on a full-body photo of the user.

Model: CatVTON (Chong et al. 2024, https://arxiv.org/abs/2407.15886), weights `zhengchong/CatVTON`
(mix-48k-1024 attention, CC BY-NC-SA 4.0: personal, non-commercial use only) on top of Stable Diffusion 1.5
inpainting (`stable-diffusion-v1-5/stable-diffusion-inpainting`, CreativeML OpenRAIL-M) with the `sd-vae-ft-mse` VAE.
CatVTON concatenates the masked person and the garment along the image height and denoises both with the
inpainting UNet, cross-attention removed and only its self-attention fine-tuned. This is a re-implementation of
that inference loop (the original repository is no longer online).

The mask of what to repaint comes from the ATR human-parsing model the processor already uses for mirror
photos, instead of DensePose + SCHP.
"""
import io
import logging
import time

import numpy as np
from PIL import Image, ImageFilter, ImageOps
from scipy import ndimage

log = logging.getLogger("armario")

H, W = 1024, 768  # CatVTON mix-48k-1024 works at this size (height x width)
STEPS = 30
GUIDANCE = 2.5
BASE = "stable-diffusion-v1-5/stable-diffusion-inpainting"
VAE = "stabilityai/sd-vae-ft-mse"
ATTN_REPO, ATTN_FILE = "zhengchong/CatVTON", "mix-48k-1024/attention/model.safetensors"

# ATR labels (mattmdjaga/segformer_b2_clothes)
HAT, HAIR, SUNGLASSES, UPPER, SKIRT, PANTS, DRESS, BELT, L_SHOE, R_SHOE = 1, 2, 3, 4, 5, 6, 7, 8, 9, 10
FACE, L_LEG, R_LEG, L_ARM, R_ARM, BAG, SCARF = 11, 12, 13, 14, 15, 16, 17

# What each kind of garment replaces, how far the mask grows (fraction of the image height) and what is kept.
KINDS = {
    "upper": ({UPPER, DRESS, L_ARM, R_ARM}, 0.025, {HAT, HAIR, SUNGLASSES, FACE, PANTS, SKIRT, L_SHOE, R_SHOE}),
    "lower": ({PANTS, SKIRT, BELT, L_LEG, R_LEG}, 0.02, {HAT, HAIR, SUNGLASSES, FACE, UPPER, L_ARM, R_ARM, L_SHOE, R_SHOE}),
    "outer": ({UPPER, DRESS, L_ARM, R_ARM, SCARF}, 0.04, {HAT, HAIR, SUNGLASSES, FACE, L_SHOE, R_SHOE}),
}
CATEGORY_KIND = {"top": "upper", "knitwear": "upper", "outerwear": "outer", "bottom": "lower"}


def fit(img: Image.Image, size=(W, H), fill=None) -> Image.Image:
    """Person: scale to cover and center-crop. Garment (fill given): scale to fit and pad with `fill`."""
    if fill is None:
        return ImageOps.fit(img, size, Image.LANCZOS, centering=(0.5, 0.4))
    out = Image.new("RGB", size, fill)
    g = ImageOps.contain(img, size, Image.LANCZOS)
    out.paste(g, ((size[0] - g.width) // 2, (size[1] - g.height) // 2))
    return out


def on_white(img: Image.Image) -> Image.Image:
    """Garment cutouts (RGBA) on white, the way CatVTON's training garments look."""
    if img.mode in ("RGBA", "LA") or "transparency" in img.info:
        rgba = img.convert("RGBA")
        bg = Image.new("RGB", rgba.size, (255, 255, 255))
        bg.paste(rgba, mask=rgba.getchannel("A"))
        return bg
    return img.convert("RGB")


def garment_mask(labels: np.ndarray, kind: str) -> np.ndarray:
    """Boolean mask of the person photo to repaint for this kind of garment (labels: ATR per pixel)."""
    replace, grow, keep = KINDS[kind]
    m = np.isin(labels, list(replace))
    if not m.any():
        raise ValueError("no se ve esa parte del cuerpo en la foto")
    h = labels.shape[0]
    m = ndimage.binary_closing(m, iterations=max(1, round(0.01 * h)))
    m = ndimage.binary_fill_holes(m)
    # Grow so a looser or longer garment has room; fill each row between its outermost masked pixels (torso width).
    m = ndimage.binary_dilation(m, iterations=max(1, round(grow * h)))
    rows = np.nonzero(m.any(1))[0]
    for y in rows:
        xs = np.nonzero(m[y])[0]
        m[y, xs[0]: xs[-1] + 1] = True
    m &= ~np.isin(labels, list(keep))
    if kind == "outer":
        # Coats and jackets are usually worn open: keep a band down the middle of the chest so the top
        # underneath stays as it is instead of being invented.
        top = np.isin(labels, [UPPER, DRESS])
        if top.any():
            ys, xs = np.nonzero(top)
            cx, w = (xs.min() + xs.max()) / 2, xs.max() - xs.min()
            y0, y1 = ys.min(), ys.min() + 0.6 * (ys.max() - ys.min())
            band = np.zeros_like(m)
            band[int(y0):int(y1), int(cx - 0.1 * w):int(cx + 0.1 * w)] = True
            m &= ~(band & top)
    return m


class TryOn:
    """CatVTON pipeline. Loaded lazily by Models; ~2.3 GB of weights, ~6-8 GB of VRAM at 1024x768 in fp16."""

    def __init__(self, device: str):
        import torch
        from diffusers import AutoencoderKL, DDIMScheduler, UNet2DConditionModel
        from huggingface_hub import hf_hub_download
        from safetensors.torch import load_file

        t = time.perf_counter()
        self.device = device
        self.dtype = torch.float16 if device == "cuda" else torch.float32
        self.scheduler = DDIMScheduler.from_pretrained(BASE, subfolder="scheduler")
        self.vae = AutoencoderKL.from_pretrained(VAE).to(device, self.dtype).eval()
        unet = UNet2DConditionModel.from_pretrained(BASE, subfolder="unet", variant="fp16", torch_dtype=torch.float16)
        # No text: cross-attention is skipped (it returns its input), self-attention gets CatVTON's weights.
        from diffusers.models.attention_processor import AttnProcessor2_0

        unet.set_attn_processor({
            name: AttnProcessor2_0() if name.endswith("attn1.processor") else SkipAttn()
            for name in unet.attn_processors
        })
        attn1 = [m for name, m in unet.named_modules() if name.endswith("attn1")]
        state = load_file(hf_hub_download(ATTN_REPO, ATTN_FILE))
        prefixes = sorted({int(k.split(".")[0]) for k in state})
        if len(prefixes) != len(attn1):
            raise RuntimeError(f"CatVTON weights for {len(prefixes)} attention blocks, UNet has {len(attn1)}")
        for module, p in zip(attn1, prefixes):
            sub = {k[len(str(p)) + 1:]: v for k, v in state.items() if k.split(".")[0] == str(p)}
            missing, unexpected = module.load_state_dict(sub, strict=False)
            if unexpected or [k for k in missing if not k.startswith(("norm", "processor"))]:
                raise RuntimeError(f"CatVTON weights do not match attention block {p}: {missing} {unexpected}")
        self.unet = unet.to(device, self.dtype).eval()
        log.info("loaded try-on model in %.1fs", time.perf_counter() - t)

    def _encode(self, img):
        import torch

        x = torch.from_numpy(np.asarray(img, dtype=np.float32) / 127.5 - 1).permute(2, 0, 1)[None]
        x = x.to(self.device, self.dtype)
        return self.vae.encode(x).latent_dist.sample() * self.vae.config.scaling_factor

    def __call__(self, person: Image.Image, garment: Image.Image, mask: np.ndarray, steps=STEPS, guidance=GUIDANCE,
                 seed: int | None = 0) -> Image.Image:
        """person, garment: RGB W x H; mask: H x W bool (True = repaint). Returns the person wearing the garment."""
        import torch

        g = torch.Generator(self.device).manual_seed(seed) if seed is not None else None
        with torch.inference_mode():
            m = torch.from_numpy(mask.astype(np.float32))[None, None].to(self.device, self.dtype)
            # Masked area = 0 in [-1, 1] (mid grey), as the inpainting model was trained.
            masked_lat = self._encode(np.where(mask[..., None], 127.5, np.asarray(person, dtype=np.float32)))
            garment_lat = self._encode(garment)
            mask_lat = torch.nn.functional.interpolate(m, size=masked_lat.shape[-2:], mode="nearest")
            cond = torch.cat([masked_lat, garment_lat], dim=-2)  # person on top, garment below
            cond_mask = torch.cat([mask_lat, torch.zeros_like(mask_lat)], dim=-2)
            # Classifier-free guidance: the unconditional half sees no garment.
            cond = torch.cat([torch.cat([masked_lat, torch.zeros_like(garment_lat)], dim=-2), cond])
            cond_mask = torch.cat([cond_mask, cond_mask])

            self.scheduler.set_timesteps(steps, device=self.device)
            latents = torch.randn(cond[:1].shape, generator=g, device=self.device, dtype=self.dtype)
            latents = latents * self.scheduler.init_noise_sigma
            for t in self.scheduler.timesteps:
                x = self.scheduler.scale_model_input(torch.cat([latents, latents]), t)
                x = torch.cat([x, cond_mask, cond], dim=1)
                noise = self.unet(x, t, encoder_hidden_states=None, return_dict=False)[0]
                uncond, c = noise.chunk(2)
                noise = uncond + guidance * (c - uncond)
                latents = self.scheduler.step(noise, t, latents, generator=g, eta=1.0).prev_sample
            latents = latents.split(latents.shape[-2] // 2, dim=-2)[0]
            out = self.vae.decode(latents / self.vae.config.scaling_factor).sample
            out = ((out[0].float().clamp(-1, 1) + 1) * 127.5).permute(1, 2, 0).cpu().numpy().astype(np.uint8)
        result = Image.fromarray(out)
        # Keep the untouched parts (face, hair, hands...) pixel-exact; blend softly at the mask edge.
        soft = Image.fromarray((mask * 255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(6))
        return Image.composite(result, person, soft)


class SkipAttn:
    """Cross-attention replaced by identity: CatVTON has no text conditioning."""

    def __call__(self, attn, hidden_states, encoder_hidden_states=None, attention_mask=None, temb=None, *args, **kwargs):
        return hidden_states


def try_on(person_bytes: bytes, garments: list[tuple[bytes, str]], models) -> tuple[bytes, dict]:
    """Dress the person photo in each garment in turn (bottoms first, then tops, then outerwear).
    garments: (image bytes, item category). Returns a JPEG and timings in ms."""
    t0 = time.perf_counter()
    person = fit(ImageOps.exif_transpose(Image.open(io.BytesIO(person_bytes))).convert("RGB"))
    order = {"lower": 0, "upper": 1, "outer": 2}
    todo = sorted(((CATEGORY_KIND[c], b) for b, c in garments if c in CATEGORY_KIND), key=lambda x: order[x[0]])
    if not todo:
        raise ValueError("solo se pueden probar prendas de arriba, de abajo o abrigos")
    timings = {}
    for k, (kind, data) in enumerate(todo):
        t = time.perf_counter()
        garment = fit(on_white(ImageOps.exif_transpose(Image.open(io.BytesIO(data)))), fill=(255, 255, 255))
        mask = garment_mask(models.segment(person), kind)
        person = models.try_on(person, garment, mask)
        timings[f"{k}_{kind}"] = round((time.perf_counter() - t) * 1000, 1)
    buf = io.BytesIO()
    person.save(buf, "JPEG", quality=90)
    timings["total"] = round((time.perf_counter() - t0) * 1000, 1)
    return buf.getvalue(), timings
