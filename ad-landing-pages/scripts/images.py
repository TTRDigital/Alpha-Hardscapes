#!/usr/bin/env python3
"""Make the phone-sized copies of the ad page photos (TTR-5110, mobile speed).

Writes smaller WebP copies to public/images/opt/ and the list of them to templates/images.json,
which render.mjs reads to give each <img> a srcset, width and height. The build itself needs nothing
extra: run this by hand only when a photo is added or replaced, then commit both.

  python3 scripts/images.py          (needs Pillow: pip install Pillow)

The originals stay where they are (og:image and Sanity paths keep working). New copies get new names,
because /images/* is cached for a year.
"""
import io
import json
from pathlib import Path

from PIL import Image, ImageCms

ROOT = Path(__file__).resolve().parent.parent
SRC = ROOT / "public"
OUT = SRC / "images" / "opt"
MANIFEST = ROOT / "templates" / "images.json"

# path on the site -> widths to make (never wider than the original), WebP quality
PHOTOS = {
    "/images/hero-patio.jpg": ([640, 960, 1280, 1600, 1920], 55),
    "/images/patio-fire-pit.webp": ([480, 800, 1200], 70),
    "/images/walkway-new-england.webp": ([480, 800, 1200], 70),
    **{f"/images/project-{n}.{ext}": ([400, 800, 1200], 70) for n, ext in
       [(1, "webp"), (2, "webp"), (3, "webp"), (4, "jpg"), (5, "jpg"), (6, "jpg"), (7, "webp"), (8, "jpg")]},
    "/images/team-member.png": ([400, 637], 80),
    "/images/torn-edge-white.png": ([828, 1440, 2880], 80),
    "/images/torn-edge-lime.png": ([828, 1440], 80),
}
# Small images: no copies, only their size (width and height on the <img> keep the layout from jumping).
SIZE_ONLY = ["/images/logo.png", "/images/logo-footer.png", "/images/logo-graphic.png", "/images/why-background.png"]

SRGB = ImageCms.createProfile("sRGB")


def to_srgb(im):
    icc = im.info.get("icc_profile")
    if not icc:
        return im
    src = ImageCms.ImageCmsProfile(io.BytesIO(icc))
    if "sRGB" in (ImageCms.getProfileDescription(src) or ""):
        return im
    mode = "RGBA" if im.mode == "RGBA" else "RGB"
    return ImageCms.profileToProfile(im, src, SRGB, outputMode=mode)


def main():
    OUT.mkdir(parents=True, exist_ok=True)
    manifest = {}
    for path, (widths, quality) in PHOTOS.items():
        im = Image.open(SRC / path.lstrip("/"))
        im = to_srgb(im)
        im = im.convert("RGBA" if im.mode in ("RGBA", "LA", "P") else "RGB")
        w0, h0 = im.size
        sizes = sorted({w for w in widths if w < w0} | ({w0} if max(widths) >= w0 else set()))
        stem = Path(path).stem
        variants = []
        for w in sizes:
            h = round(h0 * w / w0)
            name = f"{stem}-{w}.webp"
            small = im if w == w0 else im.resize((w, h), Image.LANCZOS)
            small.save(OUT / name, "WEBP", quality=quality, method=6, alpha_quality=90)
            variants.append([w, f"/images/opt/{name}"])
            print(f"{name}: {w}x{h} {(OUT / name).stat().st_size // 1024} KB")
        manifest[path] = {"w": w0, "h": h0, "v": variants}
    for path in SIZE_ONLY:
        w0, h0 = Image.open(SRC / path.lstrip("/")).size
        manifest[path] = {"w": w0, "h": h0, "v": []}
    MANIFEST.write_text(json.dumps(manifest, indent=1) + "\n")
    print(f"wrote {MANIFEST.relative_to(ROOT)}")


if __name__ == "__main__":
    main()
